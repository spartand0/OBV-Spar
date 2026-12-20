let worker,
  ready,
  abortStartup,
  counter = 0
const queue = new Map()
function stop(msg) {
  abortStartup?.(msg)
  abortStartup = null
  worker?.terminate()
  worker = null
  ready = null
  for (const { reject, timer } of queue.values()) {
    clearTimeout(timer)
    reject(Error(msg))
  }
  queue.clear()
}
export function cancel() {
  stop('Stopped.')
}
export function start() {
  if (ready) return ready
  worker = new Worker('./worker.js', { type: 'module' })
  const owner = worker
  ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (owner === worker)
        stop('Could not load compiler. Reload and try again.')
    }, 60000)
    abortStartup = (message) => {
      clearTimeout(timeout)
      reject(Error(message))
    }
    owner.onerror = (e) => {
      if (owner === worker)
        stop(e.message || 'Could not load the browser compiler.')
    }
    owner.onmessage = ({ data }) => {
      if (owner !== worker) return
      if (data.ready) {
        abortStartup = null
        clearTimeout(timeout)
        resolve()
        return
      }
      const entry = queue.get(data.id)
      if (entry) {
        queue.delete(data.id)
        clearTimeout(entry.timer)
        data.error
          ? entry.reject(Error(data.error))
          : entry.resolve(data.result)
      }
    }
  })
  return ready
}
export async function request(op, payload) {
  await start()
  return new Promise((resolve, reject) => {
    const id = ++counter
    queue.set(id, {
      resolve,
      reject,
      timer: setTimeout(
        () =>
          stop(
            'Time limit exceeded. Simplify your function or reduce the domain.',
          ),
        12000,
      ),
    })
    worker.postMessage({ op, payload, id })
  })
}

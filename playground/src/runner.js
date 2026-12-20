let worker,
  ready,
  counter = 0
const queue = new Map()
function stop(msg) {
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
  ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stop('Timed out')
      reject(Error('Could not load compiler. Reload and try again.'))
    }, 60000)
    worker.onerror = (e) => {
      clearTimeout(timeout)
      const msg = e.message || 'Could not load the browser compiler.'
      stop(msg)
      reject(Error(msg))
    }
    worker.onmessage = ({ data }) => {
      if (data.ready) {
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

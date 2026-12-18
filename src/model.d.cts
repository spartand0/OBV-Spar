type Value = string | number | boolean | null
export function machine<
  S extends string | number,
  E extends Exclude<Value, null>,
  O extends Value,
>(
  initial: S,
  step: (state: S, event: E) => readonly [S, O],
): () => (event: E) => O

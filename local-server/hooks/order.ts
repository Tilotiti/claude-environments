/** The local server's card goes above the pipeline's; every other mod keeps its place. */
export function orderRows<Row extends { plugin: string }>(rows: readonly Row[]): readonly Row[] {
  const local = rows.findIndex(row => row.plugin === 'local-server')
  const pipeline = rows.findIndex(row => row.plugin === 'heroku-pipeline')
  if (pipeline === -1 || local < pipeline) return rows
  const without = rows.filter((_, index) => index !== local)

  return without.toSpliced(pipeline, 0, rows[local]!)
}

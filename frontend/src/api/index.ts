import { HttpComparisonApi } from './httpComparisonApi'
import type { ComparisonApi } from './types'

export type { ComparisonApi, RunComparisonParams } from './types'

/** PDF files are compared by the FastAPI backend. */
export const comparisonApi: ComparisonApi = new HttpComparisonApi()

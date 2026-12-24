import { LocalComparisonApi } from './localComparisonApi'
import type { ComparisonApi } from './types'

export type { ComparisonApi, RunComparisonParams } from './types'

/** Excel files are compared in the browser; they are never uploaded. */
export const comparisonApi: ComparisonApi = new LocalComparisonApi()

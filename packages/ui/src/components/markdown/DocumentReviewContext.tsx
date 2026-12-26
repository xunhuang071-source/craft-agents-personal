import * as React from 'react'
export const DocumentReviewContext = React.createContext<{
  resolve:(path:string)=>string
  open: (path: string) => void
  render: (path: string, content: string) => React.ReactNode
} | null>(null)

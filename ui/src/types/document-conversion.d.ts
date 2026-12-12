declare module 'mammoth' {
  export type Message = {
    type: 'warning' | 'error'
    message: string
  }

  export type ConversionResult = {
    value: string
    messages: Message[]
  }

  export function convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<ConversionResult>
}

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown'

  export const gfm: (service: TurndownService) => void
}

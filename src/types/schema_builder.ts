export type SchemaSavePayload = {
  sections: Array<{
    id: string
    order: number
  }>
  fields: Array<{
    id: string
    order: number
    schemaSectionId: string
    parentFieldId: string | null
  }>
}

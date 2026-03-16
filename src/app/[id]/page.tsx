import { getSchemaById, updateSchemaStructure } from "@/actions/schema-actions"
import {
  map_schema_to_document,
} from "@/components/schema_builder/schema_builder_mapper"
import { SchemaBuilder } from "@/components/schema_builder/schema_builder"
import type { SchemaSavePayload } from "@/types/schema_builder"

type SchemaPageProps = {
  params: Promise<{
    id: string
  }>
}

export default async function SchemaPage({ params }: SchemaPageProps) {
  const { id } = await params
  const schemaResponse = await getSchemaById(id)

  if (!schemaResponse.success || !schemaResponse.data) {
    return (
      <main className="min-h-screen bg-black px-6 py-10 text-white">
        <div className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-white/[0.04] p-8">
          <h1 className="text-2xl font-semibold">Unable to load schema</h1>
          <p className="mt-3 text-sm text-slate-400">
            {schemaResponse.error ?? "Something went wrong while fetching this schema."}
          </p>
        </div>
      </main>
    )
  }

  async function save_schema_action(payload: SchemaSavePayload) {
    "use server"

    return updateSchemaStructure(id, payload)
  }

  return (
    <SchemaBuilder
      key={schemaResponse.data.id}
      initialDocument={map_schema_to_document(schemaResponse.data)}
      saveSchemaAction={save_schema_action}
    />
  )
}

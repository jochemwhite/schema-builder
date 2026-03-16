"use client"

import { DndContext, DragOverlay } from "@dnd-kit/core"
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable"

import type { ActionResponse } from "@/types/actions"
import type { Schema as CmsSchema } from "@/types/cms"
import type { SchemaSavePayload } from "@/types/schema_builder"
import type { SchemaDocument } from "@/utils/schema/schema_builder_types"

import { DragPreview, SectionCard, SectionDragPreview } from "./dnd"
import { SchemaBuilderHeader } from "./schema_builder_header"
import { SchemaBuilderToolbar } from "./schema_builder_toolbar"
import { useSchemaBuilderController } from "./use_schema_builder_controller"

type SchemaBuilderProps = {
  initialDocument: SchemaDocument
  saveSchemaAction?: (payload: SchemaSavePayload) => Promise<ActionResponse<CmsSchema>>
}

export function SchemaBuilder({ initialDocument, saveSchemaAction }: SchemaBuilderProps) {
  const controller = useSchemaBuilderController({
    initialDocument,
    saveSchemaAction,
  })

  return (
    <main className="min-h-screen  px-4 py-8 text-white sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <SchemaBuilderHeader
          description={controller.schemaDocument.description}
          title={controller.schemaDocument.title}
        />
        <SchemaBuilderToolbar
          canAddSection={!controller.isConnectedSchema}
          hasChanges={controller.hasChanges}
          isSaving={controller.isSaving}
          onAddSection={controller.handle_add_section}
          onReset={controller.handle_reset}
          onSave={controller.handle_save}
        />
        {controller.saveError ? <p className="text-sm text-rose-400">{controller.saveError}</p> : null}

        <DndContext
          sensors={controller.sensors}
          collisionDetection={controller.collision_detection}
          onDragStart={controller.handle_drag_start}
          onDragOver={controller.handle_drag_over}
          onDragEnd={controller.handle_drag_end}
          onDragCancel={controller.handle_drag_cancel}
        >
          <SortableContext items={controller.sectionIds} strategy={verticalListSortingStrategy}>
            <div className="space-y-4">
              {controller.sections.map((section) => (
                <SectionCard
                  key={section.id}
                  canDelete={!controller.isConnectedSchema}
                  isSelected={section.id === controller.selectedSectionId}
                  onDelete={controller.handle_delete_section}
                  onSelect={controller.setSelectedSectionId}
                  onToggleNestedSection={controller.handle_toggle_nested_section}
                  section={section}
                />
              ))}
            </div>
          </SortableContext>

          <DragOverlay dropAnimation={null}>
            {controller.activeItem ? <DragPreview item={controller.activeItem} /> : null}
            {controller.activeSection ? <SectionDragPreview section={controller.activeSection} /> : null}
          </DragOverlay>
        </DndContext>
      </div>
    </main>
  )
}

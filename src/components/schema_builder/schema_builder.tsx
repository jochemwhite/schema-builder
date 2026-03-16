"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core"
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable"

import type { ActionResponse } from "@/types/actions"
import type { Schema as CmsSchema } from "@/types/cms"
import type { SchemaSavePayload } from "@/types/schema_builder"

import { DragPreview } from "./drag_preview"
import { create_initial_schema_document } from "./schema_builder_data"
import {
  clone_schema_document,
  map_schema_to_document,
  serialize_schema_document,
} from "./schema_builder_mapper"
import { SectionDragPreview } from "./section_drag_preview"
import { SchemaBuilderHeader } from "./schema_builder_header"
import { SchemaBuilderToolbar } from "./schema_builder_toolbar"
import type { SchemaDocument, SchemaSection } from "./schema_builder_types"
import {
  flatten_schema,
  get_blocked_container_ids,
  move_item_between_containers,
  move_item_within_container,
  move_section,
  toggle_nested_section,
} from "./schema_builder_utils"
import { SectionCard } from "./section_card"

type SchemaBuilderProps = {
  initialDocument?: SchemaDocument
  saveSchemaAction?: (payload: SchemaSavePayload) => Promise<ActionResponse<CmsSchema>>
}

export function SchemaBuilder({ initialDocument, saveSchemaAction }: SchemaBuilderProps) {
  const defaultDocument = initialDocument ?? create_initial_schema_document()
  const [schemaDocument, setSchemaDocument] = useState<SchemaDocument>(() =>
    clone_schema_document(defaultDocument)
  )
  const [savedSchemaDocument, setSavedSchemaDocument] = useState<SchemaDocument>(() =>
    clone_schema_document(defaultDocument)
  )
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [activeDragType, setActiveDragType] = useState<"item" | "section" | null>(null)
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    defaultDocument.sections[0]?.id ?? ""
  )
  const [saveError, setSaveError] = useState<string | null>(null)
  const [isSaving, startSaveTransition] = useTransition()
  const lastOverId = useRef<UniqueIdentifier | null>(null)
  const recentlyMovedToNewContainer = useRef(false)
  const dragSnapshot = useRef<SchemaDocument | null>(null)
  const dragPointerOffsetY = useRef<number | null>(null)

  const sections = schemaDocument.sections
  const sectionIds = sections.map((section) => section.id)
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  )

  const { containers, items } = flatten_schema(sections)
  const activeItem =
    activeDragType === "item" && activeDragId ? items.get(activeDragId)?.item ?? null : null
  const activeSection =
    activeDragType === "section" && activeDragId
      ? sections.find((section) => section.id === activeDragId) ?? null
      : null
  const hasChanges =
    JSON.stringify(schemaDocument.sections) !== JSON.stringify(savedSchemaDocument.sections)
  const isConnectedSchema = Boolean(saveSchemaAction)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      recentlyMovedToNewContainer.current = false
    })

    return () => cancelAnimationFrame(frame)
  }, [sections])

  const collision_detection: CollisionDetection = (args) => {
    if (args.active.data.current?.type === "section") {
      const overId = getFirstCollision(
        closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter((container) =>
            sectionIds.includes(String(container.id))
          ),
        }),
        "id"
      )

      return overId ? [{ id: overId }] : []
    }

    const pointerIntersections = pointerWithin(args)
    const intersections = pointerIntersections.length > 0 ? pointerIntersections : rectIntersection(args)
    let overId = getFirstCollision(intersections, "id")

    if (overId != null) {
      const overIdAsString = String(overId)

      if (containers.has(overIdAsString)) {
        const containerItems = containers.get(overIdAsString)?.itemIds ?? []

        if (containerItems.length > 0) {
          const closestItem = getFirstCollision(
            closestCenter({
              ...args,
              droppableContainers: args.droppableContainers.filter((container) =>
                containerItems.includes(String(container.id))
              ),
            }),
            "id"
          )

          if (closestItem != null) {
            overId = closestItem
          }
        }
      }

      lastOverId.current = overId
      return [{ id: overId }]
    }

    if (recentlyMovedToNewContainer.current) {
      lastOverId.current = args.active.id
    }

    return lastOverId.current ? [{ id: lastOverId.current }] : []
  }

  function handle_drag_start(event: DragStartEvent) {
    dragSnapshot.current = clone_schema_document(schemaDocument)
    const dragType = event.active.data.current?.type
    dragPointerOffsetY.current = dragType === "item" ? get_pointer_offset_y(event) : null
    setActiveDragId(String(event.active.id))
    setActiveDragType(dragType === "section" ? "section" : "item")
  }

  function get_drag_target({
    activeRect,
    overId,
    overRect,
  }: {
    activeRect: DragEndEvent["active"]["rect"]["current"]["translated"]
    overId: string
    overRect: NonNullable<DragEndEvent["over"]>["rect"]
  }) {
    if (containers.has(overId)) {
      return {
        targetContainerId: overId,
        targetIndex: containers.get(overId)?.itemIds.length ?? 0,
      }
    }

    const overRecord = items.get(overId)
    if (!overRecord) {
      return null
    }

    const targetContainerId = overRecord.parentContainerId
    const destination = containers.get(targetContainerId)
    if (!destination) {
      return null
    }

    const overIndex = destination.itemIds.indexOf(overId)
    const pointerY =
      activeRect && dragPointerOffsetY.current !== null
        ? activeRect.top + dragPointerOffsetY.current
        : activeRect
          ? activeRect.top + activeRect.height / 2
          : null
    const overCenterY = overRect.top + overRect.height / 2
    const draggedBelowMidpoint = pointerY !== null && pointerY > overCenterY

    return {
      targetContainerId,
      targetIndex: overIndex + (draggedBelowMidpoint ? 1 : 0),
    }
  }

  function handle_drag_over(event: DragOverEvent) {
    if (activeDragType !== "item") {
      return
    }

    const overId = event.over ? String(event.over.id) : null
    if (!overId) {
      return
    }

    const activeId = String(event.active.id)
    const activeRecord = items.get(activeId)
    if (!activeRecord || !event.over) {
      return
    }

    const sourceContainerId = activeRecord.parentContainerId
    const target = get_drag_target({
      activeRect: event.active.rect.current.translated,
      overId,
      overRect: event.over.rect,
    })

    if (!target || sourceContainerId === target.targetContainerId) {
      return
    }

    const blockedContainers = get_blocked_container_ids(activeRecord.item)
    if (blockedContainers.has(target.targetContainerId)) {
      return
    }

    recentlyMovedToNewContainer.current = true

    setSchemaDocument((currentDocument) => ({
      ...currentDocument,
      sections: move_item_between_containers(
        currentDocument.sections,
        activeId,
        sourceContainerId,
        target.targetContainerId,
        target.targetIndex
      ),
    }))
  }

  function handle_drag_end(event: DragEndEvent) {
    setActiveDragId(null)
    setActiveDragType(null)
    lastOverId.current = null
    recentlyMovedToNewContainer.current = false

    const activeId = String(event.active.id)
    const overId = event.over ? String(event.over.id) : null
    if (!overId) {
      if (dragSnapshot.current) {
        setSchemaDocument(dragSnapshot.current)
      }
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    if (event.active.data.current?.type === "section") {
      setSchemaDocument((currentDocument) => ({
        ...currentDocument,
        sections: move_section(currentDocument.sections, activeId, overId),
      }))
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    const activeRecord = items.get(activeId)
    if (!activeRecord) {
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    const sourceContainerId = activeRecord.parentContainerId
    const sourceContainer = containers.get(sourceContainerId)
    if (!sourceContainer) {
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    if (!event.over) {
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    const isSameContainerDrop =
      overId === sourceContainerId || items.get(overId)?.parentContainerId === sourceContainerId

    if (isSameContainerDrop) {
      const currentIndex = sourceContainer.itemIds.indexOf(activeId)
      const nextIndex =
        overId === sourceContainerId
          ? sourceContainer.itemIds.length - 1
          : sourceContainer.itemIds.indexOf(overId)

      if (currentIndex === nextIndex || nextIndex < 0) {
        dragSnapshot.current = null
        dragPointerOffsetY.current = null
        return
      }

      setSchemaDocument((currentDocument) => ({
        ...currentDocument,
        sections: move_item_within_container(
          currentDocument.sections,
          sourceContainerId,
          currentIndex,
          nextIndex
        ),
      }))

      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    const target = get_drag_target({
      activeRect: event.active.rect.current.translated,
      overId,
      overRect: event.over.rect,
    })

    if (!target) {
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    const { targetContainerId, targetIndex } = target

    const blockedContainers = get_blocked_container_ids(activeRecord.item)
    if (blockedContainers.has(targetContainerId)) {
      dragSnapshot.current = null
      dragPointerOffsetY.current = null
      return
    }

    setSchemaDocument((currentDocument) => ({
      ...currentDocument,
      sections: move_item_between_containers(
        currentDocument.sections,
        activeId,
        sourceContainerId,
        targetContainerId,
        targetIndex
      ),
    }))
    dragSnapshot.current = null
    dragPointerOffsetY.current = null
  }

  function handle_drag_cancel() {
    if (dragSnapshot.current) {
      setSchemaDocument(dragSnapshot.current)
    }

    dragSnapshot.current = null
    dragPointerOffsetY.current = null
    lastOverId.current = null
    recentlyMovedToNewContainer.current = false
    setActiveDragId(null)
    setActiveDragType(null)
  }

  function handle_reset() {
    setSchemaDocument(clone_schema_document(savedSchemaDocument))
    setActiveDragId(null)
    setActiveDragType(null)
    setSaveError(null)
  }

  function handle_save() {
    if (!saveSchemaAction) {
      setSavedSchemaDocument(clone_schema_document(schemaDocument))
      setSaveError(null)
      return
    }

    startSaveTransition(async () => {
      setSaveError(null)

      const response = await saveSchemaAction(serialize_schema_document(schemaDocument))
      if (!response.success || !response.data) {
        setSaveError(response.error ?? "Unable to save the schema right now.")
        return
      }

      const nextDocument = clone_schema_document(map_schema_to_document(response.data))
      setSchemaDocument(nextDocument)
      setSavedSchemaDocument(clone_schema_document(nextDocument))
      setSelectedSectionId((currentSectionId) =>
        nextDocument.sections.some((section) => section.id === currentSectionId)
          ? currentSectionId
          : nextDocument.sections[0]?.id ?? ""
      )
    })
  }

  function handle_delete_section(sectionId: string) {
    const nextSections = sections.filter((section) => section.id !== sectionId)
    setSchemaDocument((currentDocument) => ({
      ...currentDocument,
      sections: nextSections,
    }))

    if (selectedSectionId === sectionId) {
      setSelectedSectionId(nextSections[0]?.id ?? "")
    }
  }

  function handle_add_section() {
    const nextNumber = sections.length + 1
    const nextSection: SchemaSection = {
      id: `section-custom-${nextNumber}`,
      title: `Section ${nextNumber}`,
      description: "",
      schemaId: schemaDocument.id,
      items: [
        {
          id: `field-custom-${nextNumber}-title`,
          kind: "field",
          label: `Section_${nextNumber}_Title`,
          databaseType: "text",
          fieldKey: `Section_${nextNumber}_Title`,
          fieldType: "Text",
          required: false,
          settings: null,
          validation: "",
          defaultValue: "",
          collectionId: null,
          schemaSectionId: `section-custom-${nextNumber}`,
          parentFieldId: null,
        },
      ],
    }

    setSchemaDocument((currentDocument) => ({
      ...currentDocument,
      sections: [...currentDocument.sections, nextSection],
    }))
    setSelectedSectionId(nextSection.id)
  }

  function handle_toggle_nested_section(itemId: string) {
    setSchemaDocument((currentDocument) => ({
      ...currentDocument,
      sections: toggle_nested_section(currentDocument.sections, itemId),
    }))
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(59,130,246,0.16),_transparent_24%),radial-gradient(circle_at_82%_12%,_rgba(255,255,255,0.08),_transparent_18%),linear-gradient(180deg,_#060606_0%,_#050505_100%)] px-4 py-8 text-white sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <SchemaBuilderHeader description={schemaDocument.description} title={schemaDocument.title} />
        <SchemaBuilderToolbar
          canAddSection={!isConnectedSchema}
          hasChanges={hasChanges}
          isSaving={isSaving}
          onAddSection={handle_add_section}
          onReset={handle_reset}
          onSave={handle_save}
        />
        {saveError ? <p className="text-sm text-rose-400">{saveError}</p> : null}

        <DndContext
          sensors={sensors}
          collisionDetection={collision_detection}
          onDragStart={handle_drag_start}
          onDragOver={handle_drag_over}
          onDragEnd={handle_drag_end}
          onDragCancel={handle_drag_cancel}
        >
          <SortableContext items={sectionIds} strategy={verticalListSortingStrategy}>
            <div className="space-y-4">
              {sections.map((section) => (
                <SectionCard
                  key={section.id}
                  canDelete={!isConnectedSchema}
                  isSelected={section.id === selectedSectionId}
                  onDelete={handle_delete_section}
                  onSelect={setSelectedSectionId}
                  onToggleNestedSection={handle_toggle_nested_section}
                  section={section}
                />
              ))}
            </div>
          </SortableContext>

          <DragOverlay dropAnimation={null}>
            {activeItem ? <DragPreview item={activeItem} /> : null}
            {activeSection ? <SectionDragPreview section={activeSection} /> : null}
          </DragOverlay>
        </DndContext>
      </div>
    </main>
  )
}

function get_pointer_offset_y(event: DragStartEvent) {
  const pointerY = get_event_client_y(event.activatorEvent)
  const initialTop = event.active.rect.current.initial?.top

  if (pointerY === null || initialTop === undefined) {
    return null
  }

  return pointerY - initialTop
}

function get_event_client_y(event: Event | null) {
  if (!event) {
    return null
  }

  const dragEvent = event as Event & {
    clientY?: number
    touches?: ArrayLike<{ clientY: number }>
    changedTouches?: ArrayLike<{ clientY: number }>
  }

  if (typeof dragEvent.clientY === "number") {
    return dragEvent.clientY
  }

  if ((dragEvent.touches?.length ?? 0) > 0) {
    return dragEvent.touches?.[0]?.clientY ?? null
  }

  if ((dragEvent.changedTouches?.length ?? 0) > 0) {
    return dragEvent.changedTouches?.[0]?.clientY ?? null
  }

  return null
}

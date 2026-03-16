"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import {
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

import type { ActionResponse } from "@/types/actions"
import type { Schema as CmsSchema } from "@/types/cms"
import type { SchemaSavePayload } from "@/types/schema_builder"
import {
  clone_schema_document,
  map_schema_to_document,
  serialize_schema_document,
} from "@/utils/schema/schema_builder_mapper"
import type { SchemaDocument, SchemaSection } from "@/utils/schema/schema_builder_types"
import {
  flatten_schema,
  get_blocked_container_ids,
  move_item_between_containers,
  move_item_within_container,
  move_section,
  toggle_nested_section,
} from "@/utils/schema/schema_builder_utils"

type UseSchemaBuilderControllerProps = {
  initialDocument: SchemaDocument
  saveSchemaAction?: (payload: SchemaSavePayload) => Promise<ActionResponse<CmsSchema>>
}

export function useSchemaBuilderController({
  initialDocument,
  saveSchemaAction,
}: UseSchemaBuilderControllerProps) {
  const [schemaDocument, setSchemaDocument] = useState<SchemaDocument>(() =>
    clone_schema_document(initialDocument)
  )
  const [savedSchemaDocument, setSavedSchemaDocument] = useState<SchemaDocument>(() =>
    clone_schema_document(initialDocument)
  )
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [activeDragType, setActiveDragType] = useState<"item" | "section" | null>(null)
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    initialDocument.sections[0]?.id ?? ""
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

  // Keep section dragging constrained to top-level sections and item dragging aware of nested containers.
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

  // Snapshot state at drag start so cancel/drop-outside can restore safely.
  function handle_drag_start(event: DragStartEvent) {
    dragSnapshot.current = clone_schema_document(schemaDocument)
    const dragType = event.active.data.current?.type
    dragPointerOffsetY.current = dragType === "item" ? get_pointer_offset_y(event) : null
    setActiveDragId(String(event.active.id))
    setActiveDragType(dragType === "section" ? "section" : "item")
  }

  // Resolve the destination container/index based on pointer location and hovered item midpoint.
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

  // Live-move across containers while dragging so the user sees immediate structure updates.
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

  // Finalize ordering/moves at drop and clear drag bookkeeping state.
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

  // Restore pre-drag snapshot and clear transient drag state.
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

  // Persist current ordering to the server and re-sync local state with canonical response data.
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

  return {
    activeItem,
    activeSection,
    collision_detection,
    handle_add_section,
    handle_delete_section,
    handle_drag_cancel,
    handle_drag_end,
    handle_drag_over,
    handle_drag_start,
    handle_reset,
    handle_save,
    handle_toggle_nested_section,
    hasChanges,
    isConnectedSchema,
    isSaving,
    saveError,
    schemaDocument,
    sectionIds,
    sections,
    selectedSectionId,
    sensors,
    setSelectedSectionId,
  }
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

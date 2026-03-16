"use client"

import { FileText, ImageIcon, Type } from "lucide-react"

import { cn } from "@/lib/utils"

import { DragHandle } from "./drag_handle"
import type { DragHandleProps, FieldItem, FieldType } from "./schema_builder_types"

const field_styles: Record<
  FieldType,
  {
    icon: typeof Type
    iconBox: string
    tag: string
  }
> = {
  Text: {
    icon: Type,
    iconBox: "bg-sky-100 text-sky-700",
    tag: "text-sky-300",
  },
  Image: {
    icon: ImageIcon,
    iconBox: "bg-rose-100 text-rose-700",
    tag: "text-rose-300",
  },
  "Rich Text": {
    icon: FileText,
    iconBox: "bg-indigo-100 text-indigo-700",
    tag: "text-indigo-300",
  },
}

export function FieldRow({
  field,
  dragHandle,
}: {
  field: FieldItem
  dragHandle: DragHandleProps
}) {
  const styles = field_styles[field.fieldType]
  const Icon = styles.icon

  return (
    <div className="flex items-center gap-3 rounded-[18px] border border-white/8 bg-white/[0.03] px-4 py-4 transition-colors hover:border-white/14 hover:bg-white/[0.045]">
      <DragHandle {...dragHandle} />
      <div className={cn("flex h-10 w-10 items-center justify-center rounded-2xl", styles.iconBox)}>
        <Icon className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-white">{field.label}</p>
        <p className={cn("mt-0.5 text-sm", styles.tag)}>{field.fieldType}</p>
      </div>
    </div>
  )
}

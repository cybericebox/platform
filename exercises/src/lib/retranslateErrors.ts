import type { FieldErrors, FieldValues, Path, UseFormReturn } from "react-hook-form"

/** The paths of the fields that show an error now (nested objects and arrays included). */
export function errorPaths(errors: object, prefix = ""): string[] {
  return Object.entries(errors).flatMap(([key, value]) => {
    if (!value || typeof value !== "object" || key === "ref") return []
    const path = prefix ? `${prefix}.${key}` : key
    return "type" in value ? [path] : errorPaths(value, path)
  })
}

/** Validates the fields that show an error once more, so their texts are made in the language shown now. */
export function retranslateErrors<T extends FieldValues>(form: UseFormReturn<T>): void {
  const paths = errorPaths(form.formState.errors as FieldErrors<T>) as Path<T>[]
  if (paths.length) void form.trigger(paths)
}

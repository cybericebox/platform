/**
 * exerciseErrors.test.ts — FullCode → i18n key dictionary.
 * t is mocked as "key → key" so we can check the key choice specifically.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, string | number>) => vars ? `${key} ${Object.values(vars).join(" ")}` : key }))

import { ApiError } from '@/api/client'
import {
  exerciseErrorCode,
  exerciseErrorMessage,
  ERR_EXERCISE_EXISTS,
  ERR_EXERCISE_MODIFIED,
  ERR_NO_DRAFT,
  ERR_DRAFT_ALREADY_EXISTS,
  ERR_EXERCISE_ARCHIVED,
  ERR_EXERCISE_IN_USE,
  archiveErrorDetail,
  ARCHIVE_CONTENT_ERROR_CODES,
  deviceErrorTarget,
} from './exerciseErrors'

function apiError(status: number, code: number, message: string): ApiError {
  return new ApiError(status, { Status: { Code: code, Message: message } }, message)
}

describe('exerciseErrorCode', () => {
  it('extracts the FullCode from the envelope body', () => {
    expect(exerciseErrorCode(apiError(409, 70904, 'modified'))).toBe(70904)
  })
  it('returns null for non-ApiError values', () => {
    expect(exerciseErrorCode(new Error('boom'))).toBeNull()
  })
})

describe('exerciseErrorMessage', () => {
  it('maps known domain codes to i18n keys', () => {
    expect(exerciseErrorMessage(apiError(409, ERR_EXERCISE_MODIFIED, 'x'))).toBe('admin.ex.err.modified')
    expect(exerciseErrorMessage(apiError(409, ERR_EXERCISE_EXISTS, 'x'))).toBe('admin.ex.err.exists')
    expect(exerciseErrorMessage(apiError(409, ERR_NO_DRAFT, 'x'))).toBe('admin.ex.err.noDraft')
    // the delete dialog says why the server refused: a test laboratory of the module is running
    expect(exerciseErrorMessage(new ApiError(409, { Status: { Code: 74301 } }, 'x', undefined, 74301))).toBe('Для модуля запущено тестову лабораторію. Завершіть її та спробуйте ще раз.')
    expect(exerciseErrorMessage(apiError(409, ERR_DRAFT_ALREADY_EXISTS, 'x'))).toBe('admin.ex.err.draftExists')
    expect(exerciseErrorMessage(apiError(400, 20912, 'x'))).toBe('admin.ex.err.taskCountMismatch')
    expect(exerciseErrorMessage(apiError(400, 21002, 'x'))).toBe('admin.ex.err.fileTooLarge')
  })

  it('tells a random flag nobody receives from a malformed one', () => {
    const undelivered = new ApiError(400, { Status: { Code: 20915, Context: { reason: 'random_not_delivered' } } }, 'x')
    expect(exerciseErrorMessage(undelivered)).toBe('admin.ex.err.flagRandomNotDelivered')
    expect(exerciseErrorMessage(apiError(400, 20915, 'x'))).toBe('admin.ex.err.flagInvalid')
  })

  it('answers an overload 503 with the overloaded text, a bare 503 with the generic one', () => {
    const overload = new ApiError(503, undefined, undefined, undefined, undefined, 1)
    expect(exerciseErrorMessage(overload)).toBe('error.overloaded')
    expect(exerciseErrorMessage(new ApiError(503, undefined))).toBe('admin.ex.err.generic')
    expect(exerciseErrorMessage(new ApiError(500, undefined, undefined, undefined, undefined, 1))).toBe('admin.ex.err.generic')
  })

  it('answers the overload codes (no catalog message) with the overloaded text, Retry-After or not', () => {
    expect(exerciseErrorMessage(new ApiError(503, { Status: { Code: 70431, Message: 'x' } }, 'x', undefined, 70431))).toBe('error.overloaded')
    expect(exerciseErrorMessage(new ApiError(503, { Status: { Code: 70432, Message: 'x' } }, 'x', undefined, 70432, 2))).toBe('error.overloaded')
  })

  it('falls back to generic + backend Status.Message for unknown codes', () => {
    expect(exerciseErrorMessage(apiError(500, 42, 'weird backend fact')))
      .toBe('admin.ex.err.genericWith weird backend fact')
  })

  it('falls back to plain generic for non-ApiError', () => {
    expect(exerciseErrorMessage(new TypeError('offline'))).toBe('admin.ex.err.generic')
  })
})

describe('archive and usage conflicts', () => {
  it('maps the archived and in-use conflicts to their own messages', () => {
    expect(exerciseErrorMessage(apiError(409, ERR_EXERCISE_ARCHIVED, 'archived'))).toBe('admin.ex.err.archived')
    expect(exerciseErrorMessage(apiError(409, ERR_EXERCISE_IN_USE, 'in use'))).toBe('admin.ex.err.inUse')
  })
})

describe('W4 error codes', () => {
  it.each([
    [20950, 'exercises.err.hintsInvalid'],
    [20951, 'exercises.err.hintTextRequired'],
    [70952, 'exercises.err.infrastructureNotAllowed'],
    [20953, 'exercises.err.accessInvalid'],
    [30954, 'exercises.err.proposalNotFound'],
    [70955, 'exercises.err.proposalInvalid'],
    [70956, 'exercises.err.proposalDecided'],
    [60957, 'exercises.err.forbidden'],
  ])('maps %i', (code, key) => {
    expect(exerciseErrorMessage(new ApiError(409, { Status: { Code: code, Message: 'x' } }))).toBe(key)
  })
})

describe('task description and catalog fallback', () => {
  it('maps the publish-time task description code', () => {
    expect(exerciseErrorMessage(new ApiError(400, { Status: { Code: 20938, Message: 'x' } }, 'x', undefined, 20938))).toBe('admin.ex.err.taskDescriptionRequired')
  })

  it('uses the catalog text for a code without a key', () => {
    expect(exerciseErrorMessage(new ApiError(400, { Status: { Code: 20934, Message: 'x' } }, 'x', undefined, 20934))).toContain('пресет')
  })

  it('answers a 429 with the wait message, whatever the body', () => {
    expect(exerciseErrorMessage(new ApiError(429, '', undefined, undefined, undefined, 7))).toBe('error.tooManyRequests.wait 7')
    expect(exerciseErrorMessage(new ApiError(429, { Status: { Code: 70428, Message: 'x' } }, 'x', undefined, 70428))).toBe('error.tooManyRequests')
    expect(exerciseErrorMessage(new ApiError(429, { Status: { Code: 70428, Message: 'x' } }, 'x', undefined, 70428, 30))).toBe('error.tooManyRequests.wait 30')
  })
})

describe('static test conflict', () => {
  it('maps the static-test lab-only refusal to its own message', () => {
    expect(exerciseErrorMessage(apiError(409, 70977, 'static'))).toBe('admin.ex.err.testDeployStatic')
  })
})

describe('archiveErrorDetail', () => {
  function withContext(context: Record<string, string>): ApiError {
    return new ApiError(422, { Status: { Code: 20987, Message: 'bad link', Context: context } }, 'bad link')
  }
  it('names a linked variant and its base through i18n', () => {
    expect(archiveErrorDetail(withContext({ variant: '2', linked_to: '1' }))).toBe('admin.exImport.errLinkedVariant 2 1')
  })
  it('names a plain variant as is', () => {
    expect(archiveErrorDetail(withContext({ variant: '2' }))).toBe('2')
  })
})

describe('archiveErrorDetail image reasons', () => {
  function image(code: number, context: Record<string, string>): ApiError {
    return new ApiError(409, { Status: { Code: code, Message: 'm', Context: context } }, 'm')
  }
  it('translates the reason an image file was refused for', () => {
    expect(archiveErrorDetail(image(22829, { file: 'images/web.tar', reason: 'no_amd64' }))).toBe('images/web.tar, admin.exImport.imageReason.no_amd64')
  })
  it('translates a registry reason of an export', () => {
    expect(archiveErrorDetail(image(72830, { device: 'web', reason: 'unreachable' }))).toBe('web, exercises.image.reason.unreachable')
  })
  it('translates the export reasons invalid_image and upload_missing', () => {
    expect(archiveErrorDetail(image(72830, { reason: 'invalid_image' }))).toBe('admin.exImport.imageReason.invalid_image')
    expect(archiveErrorDetail(image(72830, { reason: 'upload_missing' }))).toBe('admin.exImport.imageReason.upload_missing')
  })
  it('keeps the words of a reason that is not about an image', () => {
    const reason = 'unknown key "device" in versions[1].variants[1].tasks[2].placeholders[1]'
    expect(archiveErrorDetail(image(20980, { reason }))).toBe(reason)
  })
  it('falls back to the generic image reason for an unknown one', () => {
    expect(archiveErrorDetail(image(72830, { reason: 'zzz' }))).toBe('exercises.image.reason.unknown')
  })
})

describe('image archive error codes', () => {
  it('shows an unreadable image file under the archive field', () => {
    expect(ARCHIVE_CONTENT_ERROR_CODES.has(22829)).toBe(true)
  })
})

describe('test lab reservation errors', () => {
  it('maps reservation errors to texts', () => {
    expect(exerciseErrorMessage(apiError(409, 72517, 'The reservation has no room for this laboratory'))).toBe('admin.exDeploy.reservationFull')
    expect(exerciseErrorMessage(apiError(503, 72518, 'The resources are not ready yet, try again in a minute'))).toBe('admin.exDeploy.notReady')
    expect(exerciseErrorMessage(apiError(400, 22516, 'This run length is not offered'))).toBe('admin.exDeploy.lengthNotAllowed')
  })
})

describe('deviceErrorTarget', () => {
  const variants = [{ Topology: { Devices: [{ Name: 'web' }] } }, { Topology: { Devices: [{ Name: 'db' }, { Name: 'web' }] } }]
  const error = (context: Record<string, unknown>, code = 22831) => new ApiError(400, { Status: { Code: code, Message: 'bad image', Context: context } }, 'bad image')
  it('points at the device image named by its 1-based variant and device name', () => {
    expect(deviceErrorTarget(error({ variant: 2, device: 'web' }), variants)).toEqual({ variantIndex: 1, deviceIndex: 1, field: "Image" })
  })
  it('gives nothing for another error or an unknown place', () => {
    expect(deviceErrorTarget(error({ variant: 2, device: 'web' }, 20916), variants)).toBeNull()
    expect(deviceErrorTarget(error({ variant: 3, device: 'web' }), variants)).toBeNull()
    expect(deviceErrorTarget(error({ variant: 1, device: 'cache' }), variants)).toBeNull()
  })
})

describe("a refused launch setting", () => {
  const variants = [{ Topology: { Devices: [{ Name: "win" }] } }]
  const refused = (context: Record<string, string>) => new ApiError(400, { Status: { Code: 23506, Context: context } }, "x")

  it("says that a device has no image and points at the image field", () => {
    const missing = refused({ device: "win", field: "image", reason: "image_missing" })
    expect(deviceErrorTarget(missing, variants)).toEqual({ variantIndex: 0, deviceIndex: 0, field: "Image" })
    expect(exerciseErrorMessage(missing)).toBe("ed.c.vm.err.image_missing")
  })

  it("points at the field the server names, in the only variant when it names none", () => {
    expect(deviceErrorTarget(refused({ device: "win", field: "bootstrap", reason: "windows_no_delivery" }), variants)).toEqual({ variantIndex: 0, deviceIndex: 0, field: "Bootstrap.Script" })
    expect(deviceErrorTarget(refused({ device: "win", field: "access[1].kind", reason: "vm_web" }), variants)?.field).toBe("Access")
    expect(deviceErrorTarget(refused({ device: "win", field: "vm.firmware" }), variants)?.field).toBe("VM.Firmware")
    expect(deviceErrorTarget(refused({ device: "gone", field: "image" }), variants)).toBeNull()
  })
})

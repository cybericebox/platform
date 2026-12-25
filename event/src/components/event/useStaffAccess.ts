"use client";

import {useManageAccess} from "./useManageAccess";

// Whether the signed-in viewer is on the event's staff.
export function useStaffAccess(eventID: string | undefined, enabled = true): {staff: boolean; pending: boolean} {
    const access = useManageAccess(eventID, enabled);
    return {staff: !!access.data, pending: access.pending};
}

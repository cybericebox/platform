import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser} from "@/api/clientAuth";

// Changes when another account takes this tab over without a reload, so what holds its own data (the bell) starts
// over. Only watches the account the page already reads (IdentityGuard rechecks it); it asks for nothing itself.
export function useAccountKey(): number {
    const {data} = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, enabled: false});
    const id = data?.ID;
    const [seen, setSeen] = useState({id, changes: 0});
    if (id && id !== seen.id) setSeen({id, changes: seen.id ? seen.changes + 1 : seen.changes});
    return seen.changes;
}

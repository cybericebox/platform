import {createContext} from "react";
import type {NavigationPage} from "@/api/navigationPages";

// The pages of the top bar the server read for a visitor with no session: the links stand in the first HTML.
export const GuestPages = createContext<NavigationPage[] | undefined>(undefined);

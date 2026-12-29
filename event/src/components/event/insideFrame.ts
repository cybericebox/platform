"use client";

import {createContext, useContext} from "react";

// Which frame inside the event a screen stands in, under its side menu: the site's pages or the organisers' panel. Its
// people have no main page to go back to. Outside (under the top bar) it is null.
export const InsideContext = createContext<"site" | "panel" | null>(null);
export const useInsideFrame = () => useContext(InsideContext);

"use client";

import {createContext} from "react";

/**
 * The panel's page tells the frame its own name here; null: the menu's name stands. An empty name: there is no page
 * (a 404), so neither a title nor the page line.
 */
export const PageTitleContext = createContext<(title: string | null) => void>(() => undefined);

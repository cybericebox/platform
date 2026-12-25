'use client'

import type React from "react";
import {z} from "zod";
import QueryProvider from "@/utils/providers/queryProvider";

// zod tries Function("") to compile its parsers: the content security policy refuses it and reports each page.
z.config({jitless: true});

export function Providers({children}: { children: React.ReactNode }) {
    return (
        <QueryProvider>
            {children}
        </QueryProvider>
    );
}

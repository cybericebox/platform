// t() for the server part of a page (metadata): the language of the request, from its cookie.
import {cookies} from "next/headers"
import {parseLang, type Lang} from "@/utils/language"
import {COOKIE_LANGUAGE} from "@/utils/storageKeys"
import {catalogOf} from "./catalogs"
import {translate, type MessageVars} from "./t"

export async function requestLang(): Promise<Lang> {
    return parseLang((await cookies()).get(COOKIE_LANGUAGE)?.value)
}

export async function serverT(): Promise<(key: string, vars?: MessageVars) => string> {
    const catalog = await catalogOf(await requestLang())
    return (key, vars) => translate(catalog, key, vars)
}

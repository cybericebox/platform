import { useT } from "@/i18n/useT"

// First focusable element of every shell: jumps past the navigation to <main id="main">.
export function SkipLink() {
    const t = useT()
    return <a className="ib-skip" href="#main">{t("a11y.skipToContent")}</a>;
}

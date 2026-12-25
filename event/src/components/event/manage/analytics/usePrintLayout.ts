import {useEffect} from "react";
import {getInstanceByDom} from "echarts";

// The report on paper. The browser lays a page out for print without telling the charts, which keep their width of the
// screen: the report takes the width of the sheet before printing, and every chart is drawn again in it.
export function usePrintLayout() {
    useEffect(() => {
        const draw = () => document.querySelectorAll<HTMLElement>(".event-report [_echarts_instance_]").forEach(node => getInstanceByDom(node)?.resize({animation: {duration: 0}}));
        const before = () => {document.body.classList.add("is-printing-report"); draw();};
        const after = () => {document.body.classList.remove("is-printing-report"); draw();};
        window.addEventListener("beforeprint", before);
        window.addEventListener("afterprint", after);
        return () => {
            window.removeEventListener("beforeprint", before);
            window.removeEventListener("afterprint", after);
            document.body.classList.remove("is-printing-report");
        };
    }, []);
}

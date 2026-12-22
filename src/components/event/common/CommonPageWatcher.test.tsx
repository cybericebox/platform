// @vitest-environment jsdom
import {act,render,cleanup} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
const refresh=vi.hoisted(()=>vi.fn());
vi.mock("next/navigation",()=>({useRouter:()=>({refresh})}));
import {getServiceStatus,reportServiceAvailable} from "@/utils/serviceStatus";
import {CommonPageWatcher} from "./CommonPageWatcher";
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();reportServiceAvailable();});
describe("common publication watcher",()=>{
    it("refreshes only after the revision changes and stops on unmount",async()=>{
        vi.useFakeTimers();
        const fetcher=vi.fn().mockResolvedValueOnce(Response.json({Revision:"r1"})).mockResolvedValueOnce(Response.json({Revision:"r2"}));
        vi.stubGlobal("fetch",fetcher);
        const view=render(<CommonPageWatcher staffPreview revision="r1" />);
        await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).not.toHaveBeenCalled();
        await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(1);
        view.unmount();await act(async()=>{await vi.advanceTimersByTimeAsync(6000);});expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it("refreshes to the neutral screen on withdrawal",async()=>{
        vi.useFakeTimers();vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(null,{status:404})));
        render(<CommonPageWatcher staffPreview revision="r1" />);
        await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(1);
    });
});

it("keeps a neutral tab watching until a readable publication appears",async()=>{
    vi.useFakeTimers();
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(Response.json({Revision:"r1"}));
    vi.stubGlobal("fetch",fetcher);
    render(<CommonPageWatcher staffPreview revision={null} />);
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).not.toHaveBeenCalled();
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(1);
});
it.each(["network","503"])("feeds local revision %s failures into the outage grace policy",async failure=>{
    vi.useFakeTimers();
    vi.stubGlobal("fetch",failure==="network" ? vi.fn().mockRejectedValue(new TypeError("offline")):vi.fn().mockResolvedValue(new Response(null,{status:503})));
    render(<CommonPageWatcher staffPreview revision="r1" />);
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});
    expect(getServiceStatus()).toBe("suspect");expect(refresh).not.toHaveBeenCalled();
});
it("continues watching after readable, denied, and readable server verdicts in one mount",async()=>{
    vi.useFakeTimers();
    vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(Response.json({Revision:"r2"})));
    const view=render(<CommonPageWatcher staffPreview revision="r1" />);
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(1);
    view.rerender(<CommonPageWatcher staffPreview revision={null} />);
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});expect(refresh).toHaveBeenCalledTimes(2);
});

describe("poll interval",()=>{
    it("asks seldom for a visitor, so a moved start or finish reaches an open page",async()=>{
        vi.useFakeTimers();
        const fetcher=vi.fn().mockImplementationOnce(async()=>Response.json({Revision:"r1"})).mockImplementation(async()=>Response.json({Revision:"r2"}));
        vi.stubGlobal("fetch",fetcher);
        render(<CommonPageWatcher revision="r1" />);
        await act(async()=>{await vi.advanceTimersByTimeAsync(23_900);});expect(fetcher).not.toHaveBeenCalled();
        await act(async()=>{await vi.advanceTimersByTimeAsync(12_200);});expect(fetcher).toHaveBeenCalledTimes(1);expect(refresh).not.toHaveBeenCalled();
        await act(async()=>{await vi.advanceTimersByTimeAsync(36_100);});expect(refresh).toHaveBeenCalled();
    });
    it("checks once when the tab becomes visible and not again within 60 s",async()=>{
        // Only the timers of the 60 s gap: the visitor's own poll is left out.
        vi.useFakeTimers({toFake:["Date"]});
        const fetcher=vi.fn().mockResolvedValue(Response.json({Revision:"r1"}));
        vi.stubGlobal("fetch",fetcher);
        render(<CommonPageWatcher revision="r1" />);
        await act(async()=>{document.dispatchEvent(new Event("visibilitychange"));});expect(fetcher).toHaveBeenCalledTimes(1);
        await act(async()=>{vi.setSystemTime(Date.now()+59_000);document.dispatchEvent(new Event("visibilitychange"));});expect(fetcher).toHaveBeenCalledTimes(1);
        await act(async()=>{vi.setSystemTime(Date.now()+1_000);document.dispatchEvent(new Event("visibilitychange"));});expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it("polls every 3 s while a staff preview grant is active",async()=>{
        vi.useFakeTimers();
        const fetcher=vi.fn().mockResolvedValue(Response.json({Revision:"r1"}));
        vi.stubGlobal("fetch",fetcher);
        render(<CommonPageWatcher revision="r1" staffPreview />);
        await act(async()=>{await vi.advanceTimersByTimeAsync(2_900);});expect(fetcher).not.toHaveBeenCalled();
        await act(async()=>{await vi.advanceTimersByTimeAsync(100);});expect(fetcher).toHaveBeenCalledTimes(1);
        await act(async()=>{await vi.advanceTimersByTimeAsync(3_000);});expect(fetcher).toHaveBeenCalledTimes(2);
    });
    it("goes back to the visitor's pace when the grant goes away",async()=>{
        vi.useFakeTimers();
        const fetcher=vi.fn().mockResolvedValue(Response.json({Revision:"r1"}));
        vi.stubGlobal("fetch",fetcher);
        const view=render(<CommonPageWatcher revision="r1" staffPreview />);
        view.rerender(<CommonPageWatcher revision="r1" />);
        await act(async()=>{await vi.advanceTimersByTimeAsync(20_000);});expect(fetcher).not.toHaveBeenCalled();
    });
});

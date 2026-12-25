"use client";

import {Component, type ReactNode} from "react";
import {OutageShell} from "./OutageShell";

/** When the site frame itself throws: the bare bar with the logo link home, so the error text stays readable. */
export class FrameBoundary extends Component<{children: ReactNode; content: ReactNode}, {failed: boolean}> {
    state = {failed: false};

    static getDerivedStateFromError() {
        return {failed: true};
    }

    render() {
        if (!this.state.failed) return this.props.children;
        return <OutageShell>{this.props.content}</OutageShell>;
    }
}

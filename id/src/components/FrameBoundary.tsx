"use client"

import { Component, type ReactNode } from "react"

/** The last resort of a screen that stands in the site's frame: if the frame itself throws, `fallback` is shown. */
export class FrameBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

"use client"
import { Component } from "react"
import { Wordmark } from "@/components/brand/Wordmark"
import { BareShell } from "./BareShell"

/** When the frame itself throws: a plain bar with the logo link home, so the error text stays readable. */
export class FrameBoundary extends Component<{ children: React.ReactNode; content: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <BareShell bar={<header className="ib-topbar"><Wordmark size="sm" /></header>}>{this.props.content}</BareShell>
  }
}

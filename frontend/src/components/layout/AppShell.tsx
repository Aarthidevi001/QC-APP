import type { ReactNode } from 'react'

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto max-w-6xl px-5 pt-4 sm:px-8">
        <div className="flex items-center gap-5 rounded-2xl bg-gradient-to-r from-[#0b3d2a] to-[#1c6b45] px-5 py-3 shadow-md">
          <div className="flex w-28 shrink-0 flex-col items-center gap-1.5">
            <img src="/arsene-logo.png" alt="ARSÈNE logo" className="size-16 rounded-full ring-4 ring-white" />
            <img src="/arsene-japanese.png" alt="継続は、力なり。" className="w-28 brightness-0 invert" />
          </div>
          <div>
            <h1 className="text-xl font-bold leading-tight text-white sm:text-2xl">ARSÈNE Technology Services</h1>
            <p className="mt-1 text-sm text-white">
              QC Automation · <span className="text-[#fdd100]">Dream. Plan. Innovate.</span>
            </p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">{children}</main>
    </div>
  )
}

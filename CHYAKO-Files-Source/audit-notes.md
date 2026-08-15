# Audit Notes — 2026-08-14

The public gallery and the private owner workspace were visually checked at desktop (1280×900) and mobile (390×844) sizes. All four currently public file cards render inside the selected two-column layout without horizontal overflow. The active expiration card remains legible on mobile, and the owner publish form retains its file, optional media, expiration, and submit controls at both viewports.

Confirmed fixes during this audit include safe handling of rejected browser video-playback promises, exact-key preservation for B2 server-upload fallback, and local media routes for public gallery listings so a temporary B2 authorization failure cannot hide the full gallery.

## Second cautious review — 2026-08-14

The public gallery and owner workspace were checked again on desktop (1280×900) and mobile (390×844). Four public cards remain visible inside the chosen two-column layout. Card actions, expiration information, search controls, the owner tab navigation, and the complete publish form remain inside their containers without horizontal overflow. No cosmetic element was removed because no confirmed redundant or broken UI was found.

## Performance review — 2026-08-15

The active B2 pool remained reachable. On the local server, the first download redirect needs an external B2 authorization request, while the repeated redirect was reduced from 13.26 seconds to 0.12 seconds after the safe in-memory account and download-authorization cache warmed. Public and owner mobile views remained responsive, with the existing notification permission prompt covering the public gallery only until the visitor chooses an action.

## iOS download and toolbar review — 2026-08-15

The revised public mobile toolbar keeps file type, gallery view, and sorting in labeled groups with no clipped controls. The owner publish workspace remains readable after the increased glass transparency. The iOS download flow now separates external providers from B2: Google Drive uses the iPhone share sheet for an explicit Safari handoff, while small B2 files use a streamed native Save to Files preparation path with real bytes, speed, and time estimates.

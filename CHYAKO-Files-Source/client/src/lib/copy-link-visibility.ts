export function shouldShowCopyAction(showCopyLink: number | null | undefined, showCopyLinksByDefault: number | null | undefined) {
  return showCopyLink === 1 || showCopyLinksByDefault === 1;
}

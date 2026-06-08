export function renderSidePanel(root: HTMLElement): void {
  root.textContent = 'Note Clipper';
}

renderSidePanel(document.querySelector<HTMLDivElement>('#app')!);

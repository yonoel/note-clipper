test('renders scaffold title into a side panel root', async () => {
  document.body.innerHTML = '<main id="app"></main>';

  const { renderSidePanel } = await import('../src/sidepanel/main');
  const app = document.createElement('main');

  renderSidePanel(app);

  expect(app.textContent).toBe('Note Clipper');
});

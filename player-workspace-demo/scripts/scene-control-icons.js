const layerIcons = new Map([
  ['tokens', 'move'], ['tiles', 'layers'], ['drawings', 'pen-tool'], ['walls', 'brick-wall'],
  ['lighting', 'flame'], ['sounds', 'volume-2'], ['regions', 'shapes'],
  ['templates', 'circle-dashed'], ['notes', 'bookmark']
]);

const toolIcons = new Map([
  ['select', 'mouse-pointer'], ['target', 'crosshair'], ['ruler', 'ruler'],
  ['unconstrainedMovement', 'hand'], ['ping', 'hand'], ['togglePalette', 'panel-left-open'],
  ['das-theater', 'drama'], ['das-climb', 'footprints'], ['das-group-roll', 'dices'],
  ['das-gm-queue', 'list-checks'], ['das-combat-launch', 'swords']
]);

// Some versions of add-on tools use different IDs for the same icon.
const addOnIcons = new Map([
  ['masks-theater', 'drama'], ['theater-masks', 'drama'],
  ['person-falling', 'footprints'], ['person-running', 'footprints'], ['running', 'footprints'],
  ['dice-d20', 'dices'], ['dice', 'dices'],
  ['list-check', 'list-checks'], ['list-checks', 'list-checks'], ['tasks', 'list-checks'],
  ['swords', 'swords'], ['sword', 'swords']
]);

function addOnIcon(button) {
  const glyphs = [button, ...button.querySelectorAll('[class*="fa-"], svg[data-icon]')];
  for (const glyph of glyphs) {
    const names = [...glyph.classList]
      .filter(name => name.startsWith('fa-'))
      .map(name => name.slice(3));
    names.push(glyph.dataset.icon);
    const icon = names.map(name => addOnIcons.get(name)).find(Boolean);
    if (icon) return icon;
  }
}

export function styleSceneControls() {
  for (const button of document.querySelectorAll('#scene-controls button')) {
    const { action, control, tool } = button.dataset;
    const icon = action === 'toggleControls' ? 'panel-left-open'
      : layerIcons.get(control) ?? toolIcons.get(tool) ?? (tool ? addOnIcon(button) : undefined);
    if (icon) button.dataset.pwSceneIcon = icon;
    else delete button.dataset.pwSceneIcon;
  }
}

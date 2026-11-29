import { OUTFITS } from '../game/cosmetics';
import { isUnlocked } from '../game/unlocks';
import { CHARACTERS, characterIds, GARMENT_COLORS, HAIR_COLORS, HAIR_STYLES, playerLook, SKIN_TONE_IDS, SKIN_TONES, type CharacterId } from '../render/characters';
import type { PitcherLook } from '../render/pitcher';
import { h } from './dom';
import type { UIActions } from './ui';

/**
 * The locker room: dress your pitcher. Pick Cody or Sarah, then their skin
 * tone, hair style and colour, outfit (career outfits show a lock until won)
 * and the colours of shirt, pants, shoes and cap. Changes preview live on the
 * pitcher behind the panel and save as you go.
 */
export function lockerPanel(a: UIActions, toast: (text: string) => void): HTMLElement {
  const d = a.data;
  const panel = h('div', { class: 'shop-panel locker' });
  const owns = (id: string) => isUnlocked(d, 'outfit', id);
  const look = (): PitcherLook => playerLook(d.settings.character, d.looks[d.settings.character], owns);
  const update = (change: Partial<PitcherLook>) => {
    d.looks[d.settings.character] = { ...look(), ...change };
    a.persist();
    a.previewLook(look());
    render();
  };
  const label = (text: string) => h('div', { class: 'label' }, text);
  const swatches = (colors: string[], current: string | null, pick: (c: string) => void, names?: string[]) =>
    h('div', { class: 'swatches', style: 'flex-wrap:wrap;margin-bottom:12px' },
      ...colors.map((c, i) =>
        h('button', {
          class: `swatch${c.toLowerCase() === current?.toLowerCase() ? ' on' : ''}`,
          style: `background:${c}`,
          title: names?.[i] ?? c,
          'aria-label': names?.[i] ?? c,
          onclick: () => { a.tap(); pick(c); },
        }),
      ),
    );
  const colorRow = (text: string, current: string, pick: (c: string) => void) => [label(text), swatches(GARMENT_COLORS, current, pick)];

  const render = () => {
    const l = look();
    const c = d.settings.character;
    const ch = CHARACTERS[c];
    panel.replaceChildren(
      h('div', { class: 'brand-head' }, h('div', { class: 'bn' }, ch.name), h('div', { class: 'hd' }, `“${ch.nickname}”`)),
      h('div', { class: 'tagline' }, ch.blurb),
      h('div', { class: 'chips', style: 'margin-bottom:12px' },
        ...characterIds.map((id: CharacterId) =>
          h('button', { class: id === c ? 'on' : '', onclick: () => { a.tap(); d.settings.character = id; a.persist(); a.previewLook(look()); render(); } }, CHARACTERS[id].name.split(' ')[0]),
        ),
      ),
      label('Skin tone'),
      swatches(SKIN_TONE_IDS.map((t) => SKIN_TONES[t].swatch), SKIN_TONES[l.skin].swatch, (sw) => update({ skin: SKIN_TONE_IDS.find((t) => SKIN_TONES[t].swatch === sw)! }), SKIN_TONE_IDS.map((t) => SKIN_TONES[t].name)),
      label('Hair'),
      h('div', { class: 'chips', style: 'margin-bottom:10px' },
        ...HAIR_STYLES[l.build].map((s) => h('button', { class: s.id === l.hair ? 'on' : '', onclick: () => { a.tap(); update({ hair: s.id }); } }, s.name)),
      ),
      swatches(HAIR_COLORS.map((x) => x.color), l.hairColor, (hc) => update({ hairColor: hc }), HAIR_COLORS.map((x) => x.name)),
      label('Outfit'),
      h('div', { class: 'chips', style: 'margin-bottom:12px;flex-wrap:wrap' },
        ...OUTFITS.filter((o) => o.build === l.build).map((o) => {
          const locked = !owns(o.id);
          return h('button', {
            class: `${o.id === l.outfit ? 'on' : ''}${locked ? ' locked' : ''}`,
            onclick: () => {
              a.tap();
              if (locked) toast('Win it on the Career ladder');
              else update({ outfit: o.id });
            },
          }, locked ? `🔒 ${o.name}` : o.name);
        }),
      ),
      ...colorRow('Shirt', l.shirt, (x) => update({ shirt: x })),
      ...colorRow('Pants', l.pants, (x) => update({ pants: x })),
      ...colorRow('Shoes', l.shoes, (x) => update({ shoes: x })),
      label('Cap'),
      h('div', { class: 'chips', style: 'margin-bottom:8px' },
        h('button', { class: l.cap === null ? 'on' : '', onclick: () => { a.tap(); update({ cap: null }); } }, 'No cap'),
        h('button', { class: l.cap !== null ? 'on' : '', onclick: () => { a.tap(); update({ cap: l.cap ?? CHARACTERS.cody.look.cap }); } }, 'Cap'),
      ),
      ...(l.cap !== null ? [swatches(GARMENT_COLORS, l.cap, (x) => update({ cap: x }))] : []),
      h('button', {
        class: 'btn center',
        style: 'margin-top:6px',
        onclick: () => { a.tap('back'); delete d.looks[c]; a.persist(); a.previewLook(look()); render(); },
      }, `Reset ${ch.name.split(' ')[0]}`),
    );
  };
  render();
  a.previewLook(look());
  return panel;
}

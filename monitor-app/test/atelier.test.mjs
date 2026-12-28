import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const { atelier, effects, kitContents } = load('../out/src/atelier.js');
const { ALL_SOUND_PROFILES } = load('../out/src/typing/soundEngine.js');
const { getPreviewProgression, purchasePreviewRewardItem, equipPreviewRewardItem } = load('../out/src/previewData.js');

test('desktop and preview expose the same 94 new products and prices', () => {
  const rust = readFileSync(new URL('../src-tauri/src/catalog.rs', import.meta.url), 'utf8');
  const { rewards } = getPreviewProgression();
  assert.equal(atelier.length, 94);
  for (const item of atelier) {
    const { id, category, name, description, rarity, costCoins } = item;
    const prefix = id in kitContents
      ? 'kit("' + id + '", '
      : category === 'consumable'
        ? 'consumable("' + id + '", '
        : 'item("' + id + '", "' + category + '", ';
    assert.ok(rust.includes(prefix+JSON.stringify(rarity)+', '+JSON.stringify(name)+', '+JSON.stringify(description)+', '+costCoins+','), id);
    const reward = rewards.find(r=>r.id === id);
    assert.equal(reward.category,category);
    assert.equal(reward.costCoins,costCoins);
    assert.equal(reward.unlocked,costCoins===0);
  }
  assert.equal(effects.length,30);
  assert.deepEqual(new Set(rewards.filter(r=>r.category==='sound_pack').map(r=>r.id)),new Set(ALL_SOUND_PROFILES));
});

test('vouchers unlock their advertised products once and keep shield balances intact', () => {
  const before = getPreviewProgression();
  const after = purchasePreviewRewardItem('field_kit');
  assert.equal(after.coins,before.coins-460);
  assert.equal(after.streakShields,before.streakShields);
  for (const id of kitContents.field_kit) assert.equal(equipPreviewRewardItem(id).equipped.soundPack,id);
  assert.throws(()=>purchasePreviewRewardItem('field_kit'));
  assert.equal(getPreviewProgression().coins,after.coins);
});

test('synthesized keyboard banks have distinct, bounded PCM and silent edges', () => {
  const pcm = readFileSync(new URL('../public/keys.wav', import.meta.url));
  const frames = pcm.readUInt32LE(24)/10;
  assert.equal(frames,3200);
  assert.equal(pcm.length,44+ALL_SOUND_PROFILES.length*16*frames*2);
  assert.equal(pcm.readUInt32LE(40),pcm.length-44);
  const seen = new Set();
  for (let i=12*16;i<24*16;i++) {
    const start=44+i*frames*2;
    const bytes=pcm.subarray(start,start+frames*2);
    assert.equal(bytes.readInt16LE(0),0);
    assert.equal(bytes.readInt16LE(bytes.length-2),0);
    let peak=0;
    for(let j=0;j<bytes.length;j+=2) peak=Math.max(peak,Math.abs(bytes.readInt16LE(j)));
    assert.ok(peak>128 && peak<18000);
    seen.add(bytes.toString('base64'));
  }
  assert.equal(seen.size,192);
});

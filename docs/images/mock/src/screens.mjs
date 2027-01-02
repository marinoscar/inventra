// One entry per mock: the file name without .png. All data is invented.
import { art, bench, button as b, card, chip, composer, desktop, field, frame, garage, icon, invoice, me, phone, receipt, row, shot, tile } from './kit.mjs';

const gap = (h) => `<div style="height:${h}px"></div>`;
const kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
const tick = (on = true) => `<span class="tick${on ? '' : ' off'}">${on ? icon('check', 16) : ''}</span>`;
const count = (t) => `<span class="btn small">${t}</span>`;
const bar = (n) => `<div style="height:8px;border-radius:9px;background:#3d3d3d;overflow:hidden"><div style="width:${n}%;height:100%;background:#ffd02e"></div></div>`;
const choice = (i, t, d, on) => `<div class="card in2" style="display:flex;gap:14px;align-items:center;${on ? 'box-shadow:inset 0 0 0 2px #ffd02e' : ''}">${tile(i, on ? 'y' : '')}<div class="grow"><b>${t}</b><div class="dim">${d}</div></div></div>`;
const num = (n) => `<span class="num">${n}</span>`;
const src = (t) => `<span class="src">${icon('link', 13)}${t}</span>`;
const moved = row(tile('check', 'y'), 'Moved the cordless drill', 'Garage, wall rack to Attic', b('Undo', { ic: 'undo', small: true }));

const addWays = (photos) => `${row(tile('camera', 'y'), 'Photos', photos, icon('right', 18))}${row(tile('pencil', 'y'), 'By hand', 'Type one item. Works without AI', icon('right', 18))}${row(tile('doc', 'y'), 'A receipt', 'Photo or PDF', icon('right', 18))}${row(tile('pin', 'y'), 'Put away here', '6 things have no place yet', icon('right', 18))}`;
const placeBody = `<div class="photo" style="height:150px">${garage(false)}</div>${gap(12)}<div style="display:flex;justify-content:space-between;align-items:center"><div><b>Hillside house</b><div class="dim">87 things, 3 places inside</div></div>${chip('12 to review', 'y')}</div>${gap(14)}
  <div style="display:flex;gap:8px;white-space:nowrap">${b('Wall rack', { small: true })}${b('Workbench', { small: true })}${b('Left shelf', { small: true })}</div>${gap(18)}<b>In Garage</b>${gap(8)}
  ${row(art('drill', 48), 'Halden HD-18 cordless drill', 'Wall rack', '<b>1</b>')}${row(art('hammer', 48), 'Claw hammer', 'Workbench', '<b>1</b>')}${row(art('gloves', 48), 'Leather work gloves', 'Left shelf', '<b>3</b>')}<div class="dim" style="padding:12px 0;border-top:1px solid #3d3d3d;text-align:center">82 more</div>`;

export const SCREENS = {
  'phone-add-item': phone('Cordless drill',
    `<div class="photo" style="height:190px">${bench}</div><div style="display:flex;gap:8px;margin:10px 0 14px">${art('drill', 52, 'outline:2px solid #ffd02e')}${art('drill', 52)}<span class="thumb" style="width:52px;height:52px;border:1px dashed #6b6b67;background:none">${icon('plus')}</span><span class="dim" style="align-self:center;margin-left:4px">Add more photos</span></div>
    <div class="fields">${field('Name', 'Halden HD-18 cordless drill')}${field('Where does it go?', 'garage', 'Hillside house, Garage', 'y')}
    <div class="two">${field('Category', 'Tools')}${field('How many', '1')}</div></div>${gap(8)}
    ${kv('Brand and model', `Halden HD-18 ${chip('Label read', 'y')}`)}${kv('Voltage', `18 V ${chip('Label read', 'y')}`)}${kv('Good for', `Holes, screws ${chip('Suggested')}`)}${kv('Chuck', `1/2 in ${chip('Suggested')}`)}`,
    b('Edit', { ic: 'pencil' }) + b('Save in Garage', { main: true, grow: true })),

  'phone-add-place': phone('New place',
    `<div class="photo">${garage(true)}</div>${gap(14)}<div class="fields">${field('Name', 'Garage', '', 'y')}<div style="display:flex;gap:8px;margin-top:-4px">${chip('Workshop')}${chip('Tool room')}</div>
    <div class="two">${field('Kind', 'Room')}${field('Inside', 'Hillside house')}</div></div>${gap(10)}<p class="dim">Tool storage with open shelves, a workbench and a red cabinet.</p>${gap(14)}<b>Also add what is in it</b>${gap(8)}
    ${row(num(1), 'Left shelf', 'Shelf', tick())}${row(num(2), 'Workbench', 'Furniture', tick())}${row(num(3), 'Red cabinet', 'Furniture', tick(false))}`,
    b('Retake', { ic: 'camera' }) + b('Save garage and 2 more', { main: true, grow: true })),

  'phone-agent': phone('Ask',
    `<div class="talk">${me('I moved the drill from the garage to the attic')}${card('', moved, '', 'in2')}${gap(18)}
    <div class="attach">${art('gloves', 48)}<span class="dim">1 photo</span></div>${me('These go in the garage too, I have 2 pairs')}<p>Ready to add:</p>
    ${card('', `${row(art('gloves', 48), 'Work gloves, leather', 'Garage, Hillside house', '<b style="font-size:22px">2</b>')}${kv('Size', `Large ${chip('Label read', 'y')}`)}<div class="btns">${b('Add 2', { main: true, ic: 'check' })}${b('Edit', { ic: 'pencil' })}</div>`, '', 'in2')}${gap(18)}
    ${me('Where did I buy the drill? Can I still return it?')}<p>At <b>Northgate Hardware</b> on Dec 12, for $129.00. Yes, until <b>Jan 30</b>.</p><span class="src">${icon('doc', 14)}Invoice 77-3051</span></div>`,
    composer('Ask, or say what happened'), { back: false, bar: 'Ask' }),

  'phone-update-add': phone('Cordless drill',
    `<div style="display:flex;gap:14px;align-items:center">${art('drill', 84, 'border-radius:20px')}<div class="grow"><b>Halden HD-18 cordless drill</b><div class="dim">Attic, Hillside house</div></div></div>${gap(14)}
    ${card('Still missing', `<div style="display:flex;gap:8px;flex-wrap:wrap">${chip('Serial number', 'o')}${chip('Where you bought it', 'o')}${chip('Warranty', 'o')}</div><div class="dim" style="margin-top:10px">A photo of the label or the receipt can fill these in.</div>`)}${gap(20)}
    <h3>Add to this drill</h3>${gap(8)}
    ${row(tile('camera', 'y'), 'Take a photo', 'The label, another side, or the receipt')}${row(tile('plus', 'y'), 'Choose photos', 'Also screenshots, such as an order page')}${row(tile('doc', 'y'), 'Choose a document', 'Invoice, manual or warranty, as PDF')}${row(tile('search', 'y'), 'Look it up on the web', 'Uses the brand and model')}`, '', { bar: 'Inventory' }),

  'phone-update-review': phone('2 files added',
    `<div style="display:flex;gap:12px;align-items:center">${art('drill', 64)}<span class="thumb" style="width:64px;height:64px;flex-direction:column">${icon('doc', 24)}<span class="dim" style="font-size:12px">PDF</span></span><div class="grow"><b>Saved with your drill</b><div class="dim">Label photo, order-NG-20418.pdf</div></div></div>${gap(18)}
    <b>5 details to add</b><div class="dim" style="margin-bottom:10px">Nothing is changed until you add it.</div>
    ${row(tick(), 'Serial number', `HX-0000-EXAMPLE<br>${src('Label photo')}`, chip('Was empty'))}${row(tick(), 'Bought at', `Northgate Hardware, Dec 12<br>${src('Invoice, page 1')}`, chip('Was empty'))}${row(tick(), 'Price', `$129.00<br>${src('Invoice, page 1')}`, chip('Was empty'))}${row(tick(), 'Order and invoice', `NG-20418, 77-3051<br>${src('Invoice, page 1')}`, chip('Was empty'))}${row(tick(), 'Return by', `Jan 30, 2027<br>${src('Invoice, page 1')}`, chip('Was empty'))}${gap(12)}
    ${card('', `<div style="display:flex;justify-content:space-between;align-items:center"><b>Which voltage is right?</b>${chip('Needs you', 'o')}</div><div class="dim" style="margin-top:4px">You said 20 V. The label says 18 V.</div><div class="btns">${b('18 V, as on the label', { small: true })}${b('Keep 20 V', { small: true })}</div>`, '', 'in2')}`,
    b('Edit', { ic: 'pencil' }) + b('Add 5 details', { main: true, grow: true })),

  'phone-update-agent': phone('Ask',
    `<div class="talk"><div class="attach">${tile('doc')}<div><b>warranty-card.pdf</b><div class="dim">1 page</div></div></div>${me('This is the warranty for the drill')}<p>I kept it with your <b>cordless drill</b>. It adds two details:</p>
    ${card('', `${row(art('drill', 48), 'Cordless drill', 'Attic, Hillside house')}${kv('Warranty until', 'Dec 12, 2029')}${kv('Warranty number', 'W-4410')}<div class="btns">${b('Add both', { main: true, ic: 'check' })}${b('Edit', { ic: 'pencil' })}</div>`, '', 'in2')}${gap(18)}
    <div class="attach">${art('bits', 48)}<span class="dim">1 photo</span></div>${me('Add this picture to the drill too')}<p>This looks like a <b>drill bit set</b>, not the drill. What should I do?</p><div style="display:flex;gap:8px;flex-wrap:wrap">${b('Add it as a new item', { small: true, main: true })}${b('Keep it with the drill', { small: true })}</div></div>`,
    composer('Ask, or say what happened'), { back: false, bar: 'Ask' }),

  'phone-find': phone('Find',
    `<div class="composer" style="border-color:#ffd02e">${icon('search')}<span class="grow">the thing to hang pictures with</span><span class="sq">${icon('camera')}</span></div>${gap(18)}<b>Related to your words</b>${gap(10)}
    ${row(art('finder'), 'Stud finder', `Garage, Workbench<br>${chip('Finds studs behind a wall', 'y')}`, '<b>1</b>')}${row(art('hammer'), 'Claw hammer', `Garage, Left shelf<br>${chip('Drives nails', 'y')}`, '<b>1</b>')}${row(art('drill'), 'Cordless drill', `Attic<br>${chip('Makes holes, drives screws', 'y')}`, '<b>1</b>')}${gap(20)}
    ${card('', `<div style="display:flex;gap:14px;align-items:center">${tile('camera', 'y')}<div class="grow"><b>Have a picture of it?</b><div class="dim">Take or choose a photo to find what looks like it.</div></div></div>`)}`, '', { bar: 'Inventory', back: false }),

  'phone-find-photo': phone('Find',
    `<div class="composer" style="border-color:#ffd02e">${art('finder', 44, 'background:#4a4a48')}<span class="grow dim">Add words, such as "the small one"</span>${icon('close')}</div>${gap(18)}<div style="display:flex;justify-content:space-between"><b>Looks like your photo</b>${chip('Same one', 'y')}</div>${gap(10)}
    ${card('', `<div style="display:flex;gap:14px;align-items:center">${art('finder', 92)}<div class="grow"><b style="font-size:18px">Stud finder</b><div class="dim">Same shape, screen and round button</div></div></div><div class="item" style="margin-top:12px">${tile('pin', 'y')}<div class="grow"><b>Garage, Workbench</b><div class="dim">Hillside house, since Dec 14</div></div><b>1</b></div><div class="btns">${b('Open', { main: true })}${b('Not this one')}</div>`, '', 'in2')}${gap(22)}<b>Similar things</b>${gap(10)}
    ${row(art('drill'), 'Cordless drill', 'Attic. Also a handheld tool', '<b>1</b>')}${gap(18)}<div class="dim">Not here?</div><div class="btns" style="margin-top:8px">${b('Add it from this photo', { ic: 'plus' })}</div>`, '', { bar: 'Inventory', back: false }),

  'find': desktop('Inventory', `<div class="head" style="margin-bottom:14px"><h1>Find</h1></div><div class="composer" style="border-color:#ffd02e">${icon('search', 22)}<span class="grow" style="font-size:18px">something to fix a wobbly shelf that I bought in December</span><span class="sq">${icon('camera')}</span><span class="sq go">${icon('right')}</span></div>
    <div style="display:flex;gap:8px;align-items:center;margin:14px 0 22px"><span class="dim">Understood as</span>${chip('Fixing a shelf to a wall', 'y')}${chip('Bought in December ×', 'y')}<span class="dim">Remove one to widen the search</span></div>
    <div class="cols" style="grid-template-columns:1fr 340px"><div class="stack">${card('Best matches', `${row(art('drill', 60), 'Halden HD-18 cordless drill', `Attic, Hillside house<br>${chip('Makes holes, drives screws', 'y')} ${chip('Bought Dec 12', 'y')}`, '<b style="font-size:22px">1</b>')}${row(art('bits', 60), 'Drill bit set, 21 pieces', `Attic, Hillside house<br>${chip('For wood, metal and walls', 'y')} ${chip('Bought Dec 12', 'y')}`, '<b style="font-size:22px">1</b>')}`, chip('2', 'y'))}
    ${card('Also related', `<div class="dim" style="margin-bottom:10px">These fit your words, but were not bought in December.</div>${row(art('finder', 60), 'Stud finder', `Garage, Workbench<br>${chip('Finds studs behind a wall')}`, '<b style="font-size:22px">1</b>')}${row(art('hammer', 60), 'Claw hammer', `Garage, Left shelf<br>${chip('Drives nails')}`, '<b style="font-size:22px">1</b>')}`, chip('2'))}</div>
    <div class="stack">${card('Find by picture', `<div style="border:1px dashed #6b6b67;border-radius:16px;padding:26px 16px;text-align:center"><span class="tile y">${icon('camera')}</span><div style="margin-top:10px"><b>Drop or paste a picture</b></div><div class="dim">A photo, or an image from a web page</div></div>`)}${card('Narrow it down', `<div class="fields">${field('Category', 'Any')}${field('Property', 'Any')}</div>`)}${card('Not here?', `<div class="btns" style="margin-top:0">${b('Add it', { ic: 'plus' })}${b('Ask about it', { ic: 'ask' })}</div>`)}</div></div>`),

  'inventory-pictures': desktop('Inventory', `<div class="head"><div><h1>Inventory</h1><div class="dim">Hillside house and Lake cabin. Tools and lighting, 6 kinds of things.</div></div><div style="display:flex;gap:10px">${b('List')}${b('Pictures', { ic: 'check' })}${b('Capture', { main: true, ic: 'camera' })}</div></div>
    <div class="cols" style="grid-template-columns:repeat(3,1fr)">${[
      ['drill', 'Halden HD-18 cordless drill', 'Attic', 1, {}], ['finder', 'Stud finder', 'Garage, Workbench', 1, {}], ['bulb', 'LED bulb, E26, warm white', '3 places', 10, { at: 'xMaxYMid' }],
      ['hammer', 'Claw hammer', 'Garage, Left shelf', 1, {}], ['bits', 'Drill bit set, 21 pieces', 'Attic', 1, { fit: 'contain' }], ['gloves', 'Work gloves, large', 'Garage', 2, { at: 'xMidYMid' }],
    ].map(([n, t, w, q, o]) => `<section class="card" style="padding:0;overflow:hidden">${frame(shot(n, o), '100%', '236px', { r: 0, bg: n === 'bits' ? '#fafaf8' : '#292929' })}<div style="display:flex;gap:12px;align-items:center;padding:14px 18px 16px"><div class="grow"><b>${t}</b><div class="dim">${w}</div></div><b style="font-size:22px">${q}</b></div></section>`).join('')}</div>`),

  'picture-rules': desktop('', `<div class="head"><div><h1>How one picture is shown</h1><div class="dim">A reference for building, not a screen in the app. Any photo on the left becomes the same calm frames on the right.</div></div></div>
    ${card('', `<div style="display:grid;grid-template-columns:240px 70px 200px 300px 1fr;gap:22px;align-items:center"><b class="dim">As taken</b><b class="dim">List, 1:1</b><b class="dim">Card, 4:3</b><b class="dim">Item page, whole picture</b><b class="dim">Rule</b>
    ${[
      ['finder', 97, 136, 'Tall photo', 'Cropped around the thing, not the middle of the photo. The whole photo is one tap away.', {}, {}],
      ['bulb', 240, 135, 'Wide photo, thing at the side', 'Same rule: the thing stays in the frame.', { at: 'xMaxYMid' }, {}],
      ['bits', 136, 136, 'Shop image on white', 'Shown whole on its own white, inside rounded corners, so it does not glare or look cut out.', { fit: 'contain' }, { bg: '#fafaf8' }],
      ['receipt', 73, 136, 'Receipt or document', 'Small: the top of page 1, where the shop name is. Large: the whole page on dark.', { at: 'xMidYMin' }, {}],
    ].map(([n, w, h, t, rule, o, f]) => `<div style="height:150px;display:flex;align-items:center">${frame(shot(n), w + 'px', h + 'px', { r: 4 })}</div>${frame(shot(n, o), '64px', '64px', { r: 12, ...f })}${frame(shot(n, o), '200px', '150px', f)}${frame(shot(n, { fit: 'contain' }), '300px', '170px', f)}<div><b>${t}</b><div class="dim">${rule}</div></div>`).join('')}</div>`)}
    ${gap(20)}<div class="cols" style="grid-template-columns:repeat(4,1fr)">${[
      [`<div style="position:absolute;inset:0;background:#6a6962"></div>`, 'Loading', 'The photo’s own color holds the space, so nothing jumps.'],
      [`<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#b3b3af">${icon('box', 44)}</div>`, 'No picture yet', 'The category’s icon. Never a stock photo.'],
      [`<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#ff9466">${icon('camera', 40)}</div>`, 'Could not load', 'Says so, with Try again. The item stays usable.'],
      [`${shot('hammer')}`, 'Dark photo', 'A thin edge separates it from the dark page. Colors are not changed.'],
    ].map(([i, t, d]) => card('', `${frame(i, '100%', '120px')}<div style="margin-top:12px"><b>${t}</b><div class="dim">${d}</div></div>`)).join('')}</div>`),

  'phone-picture-view': phone('Cordless drill',
    `<div style="margin:0 -16px;height:440px;background:#0b0b0b;display:flex;align-items:center;position:relative"><div style="width:390px;height:293px">${shot('drill')}</div><span class="chip" style="position:absolute;right:14px;bottom:14px">1 of 4</span><span class="chip y" style="position:absolute;left:14px;bottom:14px">Main picture</span></div>${gap(14)}
    <div style="display:flex;gap:10px">${frame(shot('drill'), '74px', '74px', { extra: 'outline:2px solid #ffd02e;' })}${frame(shot('label'), '74px', '74px')}${frame(shot('bits', { fit: 'contain' }), '74px', '74px', { bg: '#fafaf8' })}${frame(shot('receipt', { at: 'xMidYMin' }), '74px', '74px')}</div>${gap(16)}
    <b>Photo of the drill on the bench</b><div class="dim">Added Dec 14. Pinch or double tap to zoom, swipe for the next.</div><div class="btns">${b('Adjust frame', { ic: 'pencil', small: true })}${b('Add', { ic: 'plus', small: true })}${b('More', { ic: 'more', small: true })}</div>`, '', { bar: 'Inventory' }),

  'phone-picture-main': phone('Cordless drill',
    `<div style="margin:0 -16px;height:400px;background:#0b0b0b;display:flex;align-items:center;position:relative"><div style="width:390px;height:241px">${shot('label')}</div><span class="chip" style="position:absolute;right:14px;bottom:14px">2 of 4</span></div>${gap(14)}
    <div style="display:flex;gap:10px">${[['drill', {}, 'Main'], ['label', { fit: 'contain' }, ''], ['bits', { fit: 'contain' }, ''], ['receipt', { at: 'xMidYMin' }, '']].map(([n, o, t], i) => `<div style="text-align:center">${frame(shot(n, o), '74px', '74px', { bg: n === 'bits' ? '#fafaf8' : '#3d5054', extra: i === 1 ? 'outline:2px solid #ffd02e;' : '' })}<div style="height:24px;margin-top:6px">${t ? chip(t, 'y') : ''}</div></div>`).join('')}</div>${gap(8)}
    <b>Photo of the label</b><div class="dim">Added today. The main picture is the one you see in lists, in search and on top of the item.</div>${gap(14)}<div style="display:flex">${b('Use as main picture', { main: true, grow: true, ic: 'check' })}</div><div class="btns">${b('Adjust frame', { ic: 'pencil', small: true })}${b('Add', { ic: 'plus', small: true })}${b('More', { ic: 'more', small: true })}</div>`, '', { bar: 'Inventory' }),

  'agent': desktop('Ask', `<div class="head"><div><h1>Good evening</h1><div class="dim">Hillside house and Lake cabin. 412 things.</div></div>${b('Capture', { main: true, ic: 'camera' })}</div>
    <div class="cols" style="grid-template-columns:1fr 340px"><div class="stack">${card('', `<div class="talk">
      ${me('I moved the drill from the garage to the attic')}${card('', moved, '', 'in2')}${gap(18)}
      <div class="attach">${tile('doc')}<div><b>order-NG-20418.pdf</b><div class="dim">2 pages</div></div></div>${me('Register what is in here. The bits go with the drill.')}
      <p>This is an order from <b>Northgate Hardware</b>, Dec 12. You already have the drill, so I would add the purchase to it.</p>
      ${card('Three changes to confirm', `${row(art('drill', 44), 'Add the purchase to your cordless drill', '$129.00, return by Jan 30')}${row(art('bits', 44), 'Add a drill bit set, 21 pieces', '1, in Attic, $24.50')}${row(art('gloves', 44), 'Add work gloves, large', '2, no place yet, $9.00 each', b('Choose a place', { small: true, ic: 'pin' }))}<div class="btns">${b('Record all three', { main: true, ic: 'check' })}${b('Edit', { ic: 'pencil' })}${b('Dismiss')}</div>`, '', 'in2')}</div>`)}${composer('Ask a question, say what happened, or drop a photo or document')}</div>
    <div class="stack">${card('Needs attention', `${row(tile('clock', 'o'), 'Desk lamp: return by Jan 6', 'Parcel Lane, 5 days left')}${row(tile('pin', 'o'), '2 items have no place', 'From Saturday’s photos')}`, chip('2', 'o'))}${card('Just added', `${row(art('finder', 44), 'Stud finder', 'Garage, Workbench')}${row(art('bulb', 44), 'LED bulb, E26', '6, Utility room')}${row(art('hammer', 44), 'Claw hammer', 'Garage, Left shelf')}`, '<span class="src">See all</span>')}</div></div>`),

  'invoice-review': desktop('Inventory', `<div class="head"><div><h1>Order from Northgate Hardware</h1><div class="dim">3 things found. Nothing is saved until you add it.</div></div>${b('Add 3 to inventory', { main: true, ic: 'check' })}</div>
    <div class="cols" style="grid-template-columns:470px 1fr"><div>${invoice}${gap(12)}<div class="dim" style="display:flex;gap:8px;align-items:center">${icon('doc', 16)}order-NG-20418.pdf, page 1 of 2. Highlighted: what was read.</div></div>
    <div class="stack">${card('Where it came from', `<div class="two" style="grid-template-columns:repeat(3,1fr)">${field('Seller', 'Northgate Hardware')}${field('Bought', 'Dec 12, 2026')}${field('Return by', 'Jan 30, 2027')}${field('Order number', 'NG-20418')}${field('Invoice number', '77-3051')}${field('Total', '$189.50')}</div>`, chip('All read from the invoice', 'y'))}
    ${card('Things', `${row(num(1) + art('drill', 48), 'Halden HD-18 cordless drill', 'Same as the one in your attic?', `<b>$129.00</b>${b('Yes, same one', { small: true, main: true })}${b('No, add another', { small: true })}`)}${row(num(2) + art('bits', 48), 'Drill bit set, 21 pieces', 'New. Tools', `<b>$24.50</b>${b('Attic', { small: true, ic: 'pin' })}`)}${row(num(3) + art('gloves', 48), 'Work gloves, large, 2 pairs', 'New. Supplies', `<b>$18.00</b>${b('Where does it go?', { small: true, ic: 'pin' })}`)}<div class="item dim">${tick(false)}<span class="grow">Shipping and tax, left out of your things</span><span>$18.00</span></div>`)}</div></div>`),

  // Bought but not put away yet: a shop receipt with short names, looked up on the web.
  'receipt-review': desktop('Inventory', `<div class="head"><div><h1>Receipt from Northgate Hardware</h1><div class="dim">3 things found, 12 to count. Nothing is saved until you add it.</div></div>${b('Add to inventory', { main: true, ic: 'check' })}</div>
    <div class="cols" style="grid-template-columns:400px 1fr"><div>${receipt}${gap(12)}<div class="dim" style="display:flex;gap:8px;align-items:center">${icon('camera', 16)}Photo of a receipt. Highlighted: what was read.</div></div>
    <div class="stack">${card('Where does it all go?', `${row(tile('pin', 'o'), 'No place yet', 'They wait in Put away until you store them.', b('Choose a place', { small: true }))}`)}
    ${card('Things', `${row(num(1) + art('bits', 48), 'Halden drill bit set, 21 pieces', `New. Tools. 9 details, 6 from the web<br>${src('halden.example')}`, `<b>$24.50</b>${count('1 set')}`)}
    ${row(num(2) + art('bulb', 48), 'LED bulb, E26, warm white', `You have 10, this makes 18. 7 details, 4 from the web<br>${src('lumenor.example')}`, `<b>$18.00</b>${count('8 bulbs')}`)}<div class="dim" style="margin:-4px 0 12px 102px">2 packs of 4, worked out from "4PK" and "QTY 2"</div>
    ${row(num(3) + art('gloves', 48), 'Leather work gloves, large', 'New. Supplies. 4 details. Not found on the web', `<b>$21.00</b>${count('3 pairs')}`)}<div class="item dim">${tick(false)}<span class="grow">Tax, left out of your things</span><span>$5.08</span></div>`, chip('Web search on', 'y'))}</div></div>`),

  'phone-receipt-review': phone('Receipt',
    `<div style="display:flex;gap:12px;align-items:center">${frame(shot('receipt', { at: 'xMidYMin' }), '64px', '64px')}<div class="grow"><b>Northgate Hardware</b><div class="dim">Dec 12, 2026. $68.58<br>Return by Jan 30</div></div>${b('Edit', { small: true })}</div>${gap(12)}
    ${card('', row(tile('pin', 'o'), 'No place yet', 'Put them away later', b('Choose', { small: true })), '', 'in2')}${gap(14)}<b>3 things</b><div class="dim" style="margin-bottom:8px">Names and details looked up on the web</div>
    ${row(tick() + art('bits', 48), 'Halden drill bit set', `On the receipt: HLDN BIT 21PC<br>${src('9 details, 6 from the web')}`, count('1 set'))}
    ${row(tick() + art('bulb', 48), 'LED bulb, E26', `On the receipt: LED A19 E26 4PK<br>${src('7 details, 4 from the web')}<br>You have 10, this makes 18`, count('8'))}
    ${row(tick() + art('gloves', 48), 'Leather work gloves', 'On the receipt: WRK GLV LTHR LG<br>4 details. Not found on the web', count('3 pairs'))}${gap(12)}
    ${card('', `<div style="display:flex;justify-content:space-between;align-items:center"><b>Count bulbs or packs?</b>${chip('Worked out')}</div><div class="dim" style="margin-top:4px">2 packs of 4. You count bulbs one by one.</div><div class="btns">${b('8 bulbs', { small: true, main: true })}${b('2 packs', { small: true })}</div>`, '', 'in2')}`,
    b('Add 3 things', { main: true, grow: true, ic: 'check' })),

  'phone-receipt-item': phone('Drill bit set',
    `<div style="display:flex;gap:14px;align-items:center">${art('bits', 84, 'border-radius:20px')}<div class="grow"><b>Halden drill bit set, 21 pieces</b><div class="dim">For holes in wood, metal and plastic. Tools.</div></div></div>${gap(12)}
    ${kv('How many', `1 set ${chip('Worked out')}`)}<div class="dim" style="margin:-4px 0 8px">21PC is what is in the set, not how many you bought.</div>
    ${kv('Brand', `Halden ${chip('Receipt', 'y')}`)}${kv('Pieces', `21 ${chip('Receipt', 'y')}`)}${kv('Price', `$24.50 ${chip('Receipt', 'y')}`)}
    ${gap(14)}<div style="display:flex;justify-content:space-between;align-items:center"><b>6 found on the web</b>${src('halden.example')}</div>${gap(8)}
    ${row(tick(), 'Model', 'HB-21')}${row(tick(), 'Sizes', '1/16 to 1/2 in')}${row(tick(), 'Material', 'Titanium-coated steel')}${row(tick(), 'Shank', '3-flat, 3/8 in')}${row(tick(), 'Case', 'Hard case, 9 x 5 in')}${row(tick(), 'Warranty', '1 year from purchase')}`,
    b('Edit', { ic: 'pencil' }) + b('Looks right', { main: true, grow: true })),

  'phone-put-away': phone('Put away',
    `<div class="dim" style="margin-bottom:12px">Things you have with no place yet. Choose some, then say where they go.</div><div style="display:flex;justify-content:space-between;align-items:center"><div><b>Northgate Hardware</b><div class="dim">Bought Dec 12</div></div>${b('Choose all 3', { small: true })}</div>${gap(8)}
    ${row(tick() + art('bits', 48), 'Halden drill bit set', 'Tools', '<b>1</b>')}${row(tick(false) + art('bulb', 48), 'LED bulb, E26', 'Lighting. You keep others in Utility room, shelf B', '<b>8</b>')}${row(tick() + art('gloves', 48), 'Leather work gloves', 'Supplies', '<b>3</b>')}${gap(18)}
    <div><b>Other</b><div class="dim">Added by hand</div></div>${gap(8)}${row(tick(false) + art('hammer', 48), 'Claw hammer', 'Tools', '<b>1</b>')}${gap(18)}
    ${field('Where do they go?', 'garage', 'Hillside house, Garage', 'y')}${gap(10)}<div class="btns" style="margin-top:0">${b('Photograph the shelf', { ic: 'camera', small: true })}</div>`,
    b('Put 2 in Garage', { main: true, grow: true, ic: 'check' })),

  'phone-put-away-photo': phone('1 photo',
    `<div class="photo" style="height:200px">${shot('bulbs')}</div>${gap(16)}
    ${card('', `${row(art('bulb', 52), 'LED bulb, E26, warm white', '8 in the photo', '<b style="font-size:22px">8</b>')}<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #3d3d3d;padding-top:14px"><b>Are these the 8 you bought?</b>${chip('Needs you', 'o')}</div><div class="dim" style="margin-top:4px">From Northgate Hardware, Dec 12. They have no place yet.</div>${gap(14)}<div style="display:grid;gap:10px">${b('Yes, put those 8 here', { main: true })}${b('No, these are 8 more')}</div>`, '', 'in2')}${gap(16)}
    ${field('Where are they?', 'utility shelf b', 'Hillside house, Utility room, Shelf B', 'y')}${gap(18)}
    ${kv('You have now', '18')}${kv('After "put those 8 here"', '18, all in a place')}${kv('After "8 more"', '26')}`, '', { bar: 'Inventory' }),

  // Many photos or a long invoice: it runs in the background and waits in one list.
  'phone-working': phone('36 photos',
    `<div style="display:flex;gap:8px">${frame(shot('drill'), '84px', '84px')}${frame(shot('bulbs'), '84px', '84px')}${frame(shot('hammer'), '84px', '84px')}<span class="thumb" style="width:84px;height:84px;font-weight:700">+33</span></div>${gap(18)}
    <h2>Looking at your photos</h2><div class="dim" style="margin:4px 0 14px">14 of 36 done. 22 things found so far.</div>${bar(39)}${gap(18)}
    ${card('', `<b>You can leave now</b><div class="dim" style="margin-top:4px">All 36 photos are uploaded, so it keeps going without you. We tell you when it is done, and it waits in To review.</div>`, '', 'in2')}${gap(18)}
    <b>Found so far</b>${gap(8)}${row(art('drill', 48), 'Cordless drill', 'Photo 1', chip('New'))}${row(art('bulb', 48), 'LED bulb, E26', 'Photo 2. You have 10', '<b>8</b>')}${row(art('hammer', 48), 'Claw hammer', 'Photo 3', chip('New'))}`,
    b('Review 22 now') + b('Leave it running', { main: true, grow: true })),

  'phone-to-review': phone('To review',
    `<div class="dim" style="margin-bottom:10px">What Inventra found. Nothing is in your inventory until you add it.</div><b>Ready for you</b>${gap(8)}
    ${row(frame(shot('receipt', { at: 'xMidYMin' }), '52px', '52px'), 'Northgate Hardware, 34 things', 'Invoice, Dec 12. 3 questions', chip('Ready', 'y'))}
    ${row(frame(shot('drill'), '52px', '52px'), 'Garage, 9 things left', '12 photos. You added 15 of 24', chip('Ready', 'y'))}${gap(16)}<b>Still working</b>${gap(8)}
    ${row(frame(shot('bulbs'), '52px', '52px'), '36 photos, no place yet', `14 of 36 done. 22 things so far${gap(8)}${bar(39)}`)}
    ${row(tile('doc'), 'order-NG-20977.pdf', 'Waiting its turn')}${gap(16)}<b>Needs a hand</b>${gap(8)}
    ${row(tile('camera', 'o'), '2 photos could not be read', 'Too dark. The other 10 are ready', b('Retake', { small: true }))}`, '', { bar: 'Inventory' }),

  'phone-review-many': phone('34 things',
    `<div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">${frame(shot('receipt', { at: 'xMidYMin' }), '52px', '52px')}<div class="grow"><b>Northgate Hardware</b><div class="dim">Invoice, Dec 12. No place yet</div></div></div>
    <div style="display:flex;gap:8px;margin-bottom:14px;white-space:nowrap">${chip('All 34')}${chip('Ready 31', 'y')}${chip('Questions 3', 'o')}</div>
    <div style="display:flex;justify-content:space-between;align-items:center"><span style="display:flex;gap:12px;align-items:center">${tick(false)}<b>30 of 31 selected</b></span><span class="src">Select all</span></div>${gap(10)}
    ${row(tick() + art('bits', 44), 'Halden drill bit set', 'New. Tools. $24.50', '<b>1 set</b>')}${row(tick() + art('bulb', 44), 'LED bulb, E12', 'You have 4. $12.00', '<b>6</b>')}${row(tick(false) + art('gloves', 44), 'Leather work gloves', 'New. Supplies. $21.00', '<b>3 pairs</b>')}${row(tick() + art('hammer', 44), 'Claw hammer', 'New. Tools. $19.00', '<b>1</b>')}${row(tick() + art('finder', 44), 'Stud finder', 'New. Tools. $32.00', '<b>1</b>')}
    <div class="dim" style="padding:12px 0;border-top:1px solid #3d3d3d;text-align:center">26 more</div>
    ${card('', `<b>For the 30 selected</b><div class="btns" style="margin-top:10px">${b('Set a place', { small: true, ic: 'pin' })}${b('Category', { small: true })}${b('Do not add', { small: true, ic: 'close' })}</div>`, '', 'in2')}`,
    b('One by one') + b('Add 30', { main: true, grow: true, ic: 'check' })),

  'phone-review-one': phone('Question 2 of 3',
    `${bar(66)}${gap(16)}<div style="display:flex;gap:14px;align-items:center">${art('bulb', 84, 'border-radius:20px')}<div class="grow"><h3>LED bulb, E26, warm white</h3><div class="dim">On the invoice: LED A19 E26 4PK, QTY 2</div></div></div>${gap(16)}
    ${card('', `<div style="display:flex;justify-content:space-between;align-items:center"><b>Count bulbs or packs?</b>${chip('Needs you', 'o')}</div><div class="dim" style="margin:4px 0 14px">2 packs of 4 is 8 bulbs.</div><div style="display:grid;gap:10px">${b('8 bulbs', { main: true })}${b('2 packs')}</div>`, '', 'in2')}${gap(10)}
    ${kv('Category', 'Lighting')}${kv('Price', '$18.00')}${kv('You have', '10')}${kv('Place', 'No place yet')}${gap(10)}<span class="src">${icon('link', 13)}7 details, 4 from the web</span>`,
    b('Do not add') + b('Edit', { ic: 'pencil' }) + b('Skip', { grow: true })),

  'review-many': desktop('Inventory', `<div class="head"><div><h1>34 things from Northgate Hardware</h1><div class="dim">Invoice, Dec 12. Nothing is in your inventory until you add it.</div></div><div style="display:flex;gap:10px">${b('One by one')}${b('Add 30 selected', { main: true, ic: 'check' })}</div></div>
    <div style="display:flex;gap:10px;align-items:center;margin-bottom:16px">${chip('All 34')}${chip('Ready 31', 'y')}${chip('Questions 3', 'o')}<span class="grow"></span><span class="dim">30 selected</span>${b('Set a place', { small: true, ic: 'pin' })}${b('Category', { small: true })}${b('Do not add', { small: true, ic: 'close' })}</div>
    <div class="cols" style="grid-template-columns:1fr 360px">${card('', `<div style="display:flex;gap:14px;align-items:center;padding-bottom:12px" class="dim">${tick(false)}<span class="grow">Select all 31 that are ready</span><span style="width:110px">Place</span><span style="width:70px">Price</span><span style="width:76px;text-align:right">How many</span></div>
    ${[['bits', 'Halden drill bit set, 21 pieces', 'New. Tools. 9 details', '24.50', '1 set', 1], ['hammer', 'Claw hammer, 16 oz', 'New. Tools. 6 details', '19.00', '1', 1], ['gloves', 'Leather work gloves, large', 'New. Supplies. 4 details', '21.00', '3 pairs', 0], ['finder', 'Stud finder', 'New. Tools. 7 details', '32.00', '1', 1], ['drill', 'Halden HD-18 cordless drill', 'New. Tools. 11 details', '129.00', '1', 1], ['bits', 'Screwdriver bit set, 32 pieces', 'New. Tools. 8 details', '16.00', '1 set', 1], ['bulb', 'LED bulb, E12, soft white', 'You have 4. Lighting. 6 details', '12.00', '6', 1]].map(([i, n, d, p, q, on]) => `<div class="item"${i === 'hammer' ? ' style="background:#292929;margin:0 -12px;padding:12px;border-radius:12px"' : ''}>${tick(!!on)}${art(i, 44)}<div class="grow"><b>${n}</b><div class="dim">${d}</div></div><span class="dim" style="width:110px">No place yet</span><span style="width:70px">$${p}</span><b style="width:76px;text-align:right">${q}</b></div>`).join('')}<div class="dim" style="padding-top:14px;border-top:1px solid #3d3d3d;text-align:center">24 more ready</div>`)}
    ${card('Claw hammer, 16 oz', `<div style="display:flex;justify-content:center;padding:6px 0 14px">${art('hammer', 130, 'border-radius:24px')}</div>${kv('On the invoice', 'HMR CLAW 16OZ')}${kv('How many', '1')}${kv('Head', `Steel, 16 oz ${chip('Invoice', 'y')}`)}${kv('Handle', `Hickory ${chip('Web')}`)}${kv('Length', `13 in ${chip('Web')}`)}${gap(8)}${src('halden.example')}<div class="btns">${b('Edit', { ic: 'pencil', small: true })}${b('Do not add', { small: true })}</div>`)}</div>`),

  // Several photos: of one thing, or of several things.
  'phone-capture-choose': phone('Add from photos',
    `<b>What is in the photos?</b>${gap(10)}<div style="display:grid;gap:10px">
    ${choice('box', 'One thing', 'Every photo is the same item: front, back, label, box', true)}${choice('copy', 'Several things', 'Different items. Some can have more than one photo')}${choice('home', 'A place', 'A room, shelf or cabinet')}</div>${gap(20)}
    <div style="display:flex;justify-content:space-between;align-items:center"><b>4 photos</b><span class="dim">Up to 40</span></div>${gap(10)}<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${['drill', 'drillbox', 'label', 'drillback'].map((n) => frame(shot(n), '100%', '82px')).join('')}</div><div class="btns">${b('Take a photo', { ic: 'camera', small: true })}${b('Choose photos', { ic: 'plus', small: true })}</div>${gap(18)}
    ${field('Where does it go? (optional)', '<span class="dim" style="font-size:16px">No place yet</span>')}${gap(16)}
    ${row(tile('search', 'y'), 'Look up details on the web', 'Uses only the name, brand, model and codes', '<span class="chip y">On</span>')}`,
    b('Find details', { main: true, grow: true })),

  'phone-one-thing': phone('Cordless drill',
    `<div class="photo" style="height:170px">${bench}</div><div style="display:flex;gap:8px;margin:10px 0 6px">${frame(shot('drill'), '56px', '56px', { extra: 'outline:2px solid #ffd02e;' })}${['drillbox', 'label', 'drillback'].map((n) => frame(shot(n), '56px', '56px')).join('')}<span class="thumb" style="width:56px;height:56px;border:1px dashed #6b6b67;background:none">${icon('plus')}</span></div><div class="dim" style="margin-bottom:14px">4 photos, 1 item. All stay with it.</div>
    <div class="fields">${field('Name', 'Halden HD-18 cordless drill')}<div class="two">${field('Category', 'Tools')}${field('How many', '1')}</div></div>${gap(8)}
    ${kv('Brand and model', `Halden HD-18 ${chip('Photo 3', 'y')}`)}${kv('Serial number', `HX-0000-EXAMPLE ${chip('Photo 3', 'y')}`)}${kv('In the box', `Charger, case ${chip('Photo 2', 'y')}`)}${gap(14)}
    <div style="display:flex;justify-content:space-between;align-items:center"><b>5 found on the web</b>${src('halden.example')}</div>${gap(8)}${row(tick(), 'Battery', '18 V, 2.0 Ah')}${row(tick(), 'Chuck', '1/2 in')}${row(tick(), 'Speed', 'Up to 1,500 rpm')}${row(tick(), 'Weight', '3.4 lb')}${row(tick(), 'Warranty', '3 years from purchase')}`,
    b('Edit', { ic: 'pencil' }) + b('Add to inventory', { main: true, grow: true, ic: 'check' })),

  'phone-photo-groups': phone('7 photos, 3 things',
    `<div class="dim" style="margin-bottom:12px">Photos of the same thing are together. Wrong? Hold a photo and move it.</div>
    ${card('', `${row(tick() + art('drill', 44), 'Halden HD-18 cordless drill', `New. Tools<br>${src('11 details, 5 from the web')}`, '<b>1</b>')}<div style="display:flex;gap:8px">${['drill', 'drillbox', 'label'].map((n) => frame(shot(n), '64px', '64px')).join('')}</div>`, '', 'in2')}${gap(12)}
    ${card('', `${row(tick() + art('bulb', 44), 'LED bulb, E26, warm white', `You have 10<br>${src('7 details, 4 from the web')}`, '<b>8</b>')}<div style="display:flex;gap:8px">${frame(shot('bulbs'), '64px', '64px')}${frame(shot('bulb'), '64px', '64px')}</div>`, '', 'in2')}${gap(12)}
    ${card('', `${row(tick(false) + art('hammer', 44), 'Claw hammer', 'New. Tools. 4 details', '<b>1</b>')}<div style="display:flex;gap:8px;margin-bottom:14px">${frame(shot('hammer'), '64px', '64px')}${frame(shot('hammer', { at: 'xMinYMin' }), '64px', '64px')}</div><div style="display:flex;justify-content:space-between;align-items:center"><b>One hammer or two?</b>${chip('Needs you', 'o')}</div><div class="btns" style="margin-top:10px">${b('The same one', { small: true, main: true })}${b('Two hammers', { small: true })}</div>`, '', 'in2')}`,
    b('One by one') + b('Add 2 ready', { main: true, grow: true, ic: 'check' })),

  'phone-move-photo': phone('Move this photo',
    `<div class="photo" style="height:200px">${shot('label')}</div><div class="dim" style="margin:10px 0 18px">Now with: Halden HD-18 cordless drill</div><b>It shows</b>${gap(8)}
    ${row(art('drill', 48), 'Halden HD-18 cordless drill', '3 photos', tick())}${row(art('bulb', 48), 'LED bulb, E26, warm white', '2 photos', tick(false))}${row(art('hammer', 48), 'Claw hammer', '2 photos', tick(false))}${row(tile('plus', 'y'), 'Something else', 'Make it its own item', tick(false))}${gap(14)}
    <div class="dim">Both items are read again with the right photos. What you typed is kept.</div>`,
    b('Remove photo') + b('Done', { main: true, grow: true })),

  // From a place: everything added there goes in that place.
  'phone-place': phone('Garage', placeBody, b('Add things', { main: true, grow: true, ic: 'plus' }), { bar: 'Properties' }),

  // The same page with the add panel open over it.
  'phone-place-add': phone('Garage', placeBody, b('Add things', { main: true, grow: true, ic: 'plus' }), { bar: 'Properties' }).replace('</style>', '</style>' + `<div style="position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:2"></div><div style="position:fixed;left:0;right:0;bottom:0;z-index:3;background:#1d1d1d;border-radius:24px 24px 0 0;padding:10px 20px 24px"><div style="width:40px;height:4px;border-radius:4px;background:#6b6b67;margin:0 auto 16px"></div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h2>Add to Garage</h2>${icon('close', 24)}</div>${addWays('One thing or many, up to 40 photos')}</div>`),

  'phone-place-photos': phone('Add to Garage',
    `${card('', row(tile('pin', 'y'), 'Everything goes in Garage', 'Hillside house. You can change any item later', b('Change', { small: true })), '', 'in2')}${gap(18)}
    <div style="display:flex;gap:8px;margin-bottom:16px">${b('Several things', { small: true, main: true })}${b('One thing', { small: true })}</div>
    <div style="display:flex;justify-content:space-between;align-items:center"><b>40 photos</b><span class="dim">31 of 40 uploaded</span></div>${gap(10)}${bar(78)}${gap(12)}
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${['drill', 'hammer', 'bulbs', 'finder', 'bits', 'gloves', 'drillbox', 'label', 'drillback', 'bulb', 'hammer'].map((n) => frame(shot(n), '100%', '82px')).join('')}<span class="thumb" style="height:82px;font-weight:700">+29</span></div>${gap(18)}
    ${card('', `<b>Keep Inventra open while photos upload</b><div class="dim" style="margin-top:4px">About a minute. After that you can leave, and we tell you when they are ready to review.</div>`, '', 'in2')}`,
    b('Cancel') + b('Find what is in them', { main: true, grow: true })),

  'phone-place-review': phone('31 things for Garage',
    `${card('', row(tile('pin', 'y'), 'All go in Garage', 'Hillside house', b('Change', { small: true })), '', 'in2')}${gap(14)}
    <div style="display:flex;gap:8px;margin-bottom:14px;white-space:nowrap">${chip('New 23', 'y')}${chip('Questions 2', 'o')}${chip('Already here 6')}</div>
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">${tick()}<b>All 23 new things selected</b></div>
    ${row(tick() + frame(shot('finder'), '48px', '48px'), 'Stud finder', 'Tools. 7 details', '<b>1</b>')}${row(tick() + frame(shot('bits'), '48px', '48px'), 'Screwdriver bit set', 'Tools. 8 details<br>In Garage, Workbench', '<b>1 set</b>')}${row(tick() + frame(shot('bulbs'), '48px', '48px'), 'LED bulb, E26', 'You have 10 in other places', '<b>8</b>')}
    <div class="dim" style="padding:12px 0;border-top:1px solid #3d3d3d;text-align:center">20 more</div>
    ${card('', `<b>6 things are already in Garage</b><div class="dim" style="margin:4px 0 10px">They are not added again. The new photos can be kept with them.</div>${row(art('drill', 44), 'Halden HD-18 cordless drill', 'You have 1 here', b('It is another', { small: true }))}${row(art('hammer', 44), 'Claw hammer', 'You have 1 here', b('It is another', { small: true }))}`, '', 'in2')}`,
    b('One by one') + b('Add 23 to Garage', { main: true, grow: true, ic: 'check' })),

  'place-add': desktop('Properties', `<div class="head"><div><div class="dim">Hillside house</div><h1>Garage</h1><div class="dim">87 things, 3 places inside</div></div><div style="display:flex;gap:10px">${b('12 to review')}${b('Move', { ic: 'right' })}${b('Add things', { main: true, ic: 'plus' })}</div></div>
    <div class="cols" style="grid-template-columns:1fr 400px">${card('In Garage', `${row(art('drill', 52), 'Halden HD-18 cordless drill', 'Wall rack. Tools', '<b>1</b>')}${row(art('hammer', 52), 'Claw hammer, 16 oz', 'Workbench. Tools', '<b>1</b>')}${row(art('gloves', 52), 'Leather work gloves, large', 'Left shelf. Supplies', '<b>3 pairs</b>')}${row(art('finder', 52), 'Stud finder', 'Workbench. Tools', '<b>1</b>')}<div class="dim" style="padding-top:14px;border-top:1px solid #3d3d3d">81 more</div>`, b('Search in Garage', { small: true, ic: 'search' }))}
    <div class="stack">${card('', `<div class="photo">${garage(false)}</div><div class="dim" style="margin-top:12px">Tool storage with open shelves, a workbench and a red cabinet.</div>`)}${card('Places inside', `<div style="display:flex;gap:10px;flex-wrap:wrap">${b('Wall rack', { ic: 'pin' })}${b('Workbench', { ic: 'pin' })}${b('Left shelf', { ic: 'pin' })}${b('Add place', { ic: 'plus' })}</div>`)}</div></div>`).replace('</style>', '</style>' + `<div style="position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:2"></div><div style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:520px;z-index:3;background:#1d1d1d;border:1px solid #3d3d3d;border-radius:24px;padding:24px 26px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h2>Add to Garage</h2>${icon('close', 24)}</div>${addWays('Choose or drop up to 40 photos')}</div>`),

  'item-story': desktop('Inventory', `<div style="display:flex;gap:24px;align-items:center;margin-bottom:24px">${art('drill', 148, 'border-radius:28px')}<div class="grow"><h1>Halden HD-18 cordless drill</h1><div class="dim" style="margin:4px 0 12px;font-size:15px">Makes holes in wood, metal and walls, and drives screws. Tools.</div><div style="display:flex;gap:10px">${b('Move', { main: true, ic: 'right' })}${b('Add photo or document', { ic: 'plus' })}${b('Find out more', { ic: 'search' })}${b('Edit', { ic: 'pencil' })}</div></div><div><div class="dim">It is in</div><div style="font-size:26px;font-weight:800">Attic</div><div class="dim">Hillside house, since today</div></div></div>
    <div class="cols" style="grid-template-columns:1fr 390px"><div class="stack">
    ${card('4 details found for you', `<div class="dim" style="margin-bottom:10px">From the label photo you just added, and the web. Nothing is saved until you add it.</div>${row(tick(), 'Serial number', `HX-0000-EXAMPLE. ${src('Label photo')}`)}${row(tick(), 'Battery', `18 V, 2.0 Ah, charger included. ${src('halden.example')}`)}${row(tick(), 'Warranty', `3 years from purchase. ${src('halden.example')}`)}${row(tick(false), 'Voltage', `You said 20 V, the label says 18 V. ${src('Label photo')}`, chip('Which is right?', 'o'))}<div class="btns">${b('Add 3 details', { main: true, ic: 'check' })}${b('Not now')}</div>`, chip('New', 'y'))}
    ${card('Photos and documents', `<div style="display:flex;gap:12px">${art('drill', 96)}${art('drill', 96)}${art('bits', 96)}<span class="thumb" style="width:96px;height:96px;flex-direction:column;gap:5px">${icon('doc', 28)}<span class="dim">Invoice</span></span><span class="thumb" style="width:96px;height:96px;background:none;border:1px dashed #6b6b67">${icon('plus', 26)}</span></div>`, '<span class="dim">4</span>')}
    ${card('History', `${row(tile('right'), 'Moved to the attic', 'From Garage, wall rack. You said so in Ask.', `<span class="dim">Today</span>${b('Undo', { small: true, ic: 'undo' })}`)}${row(tile('doc'), 'Purchase added', 'From order NG-20418', '<span class="dim">Today</span>')}${row(tile('plus', 'y'), 'Added from a photo', 'Garage, wall rack', '<span class="dim">Dec 14</span>')}`)}</div>
    <div class="stack">${card('Where it came from', `${kv('Seller', 'Northgate Hardware')}${kv('Bought', 'Dec 12, 2026')}${kv('Price', '$129.00')}${kv('Order', 'NG-20418')}${kv('Invoice', '77-3051')}${row(tile('clock', 'y'), 'You can still return it', 'Until Jan 30, 29 days left')}<div class="btns" style="margin-top:4px">${b('Open invoice', { ic: 'doc' })}</div>`)}
    ${card('Details', `${kv('Brand', 'Halden')}${kv('Model', 'HD-18')}${kv('Power', 'Battery')}${kv('Chuck', '1/2 in')}${kv('Color', 'Yellow and grey')}`)}</div></div>`),

  'item-count': desktop('Inventory', `<div style="display:flex;gap:24px;align-items:center;margin-bottom:24px">${art('bulb', 148, 'border-radius:28px')}<div class="grow"><h1>LED bulb, E26, warm white</h1><div class="dim" style="margin:4px 0 12px;font-size:15px">Lights a lamp or ceiling fixture with a standard screw base. Lighting.</div><div style="display:flex;gap:10px">${b('Use', { main: true, ic: 'minus' })}${b('Add', { ic: 'plus' })}${b('Move', { ic: 'right' })}${b('Fix count', { ic: 'pencil' })}</div></div><div><div class="dim">You have</div><div style="font-size:40px;font-weight:800;line-height:1.1">10</div><div class="dim">counted Dec 12</div></div></div>
    <div class="cols" style="grid-template-columns:1fr 390px"><div class="stack">${card('Where they are', `${row(tile('pin', 'y'), 'Utility room, shelf B', 'Hillside house', '<b style="font-size:22px">4</b>')}${row(tile('pin', 'y'), 'Hall closet', 'Hillside house. Open box', '<b style="font-size:22px">2</b>')}${row(tile('pin', 'y'), 'Storage', 'Lake cabin', '<b style="font-size:22px">4</b>')}`)}
    ${card('History', `${row(tile('plus', 'y'), 'Added 4', 'Utility room, shelf B. From order PL-5531', `<span class="dim">Dec 12</span>${b('Undo', { small: true, ic: 'undo' })}`)}${row(tile('right'), 'Moved 4 to Lake cabin', 'From Hall closet', '<span class="dim">Sep 2</span>')}${row(tile('pencil'), 'Count fixed, 7 to 6', 'Hall closet', '<span class="dim">Aug 20</span>')}${row(tile('plus', 'y'), 'Added 7', 'Hall closet', '<span class="dim">Aug 3</span>')}`)}</div>
    <div class="stack">${card('Where they came from', `${row(tile('cart'), 'Parcel Lane', '4 on Dec 12, $11.96. Order PL-5531')}${row(tile('cart'), 'Northgate Hardware', '7 on Aug 3, $20.93. Invoice 76-0087')}`)}${card('Details', `${kv('Base', 'E26')}${kv('Power', '8 W LED')}${kv('Color', '2700 K, warm')}${kv('Keep at least', '4')}`)}${card('Photos and documents', `<div style="display:flex;gap:12px">${art('bulb', 84)}<span class="thumb" style="width:84px;height:84px;flex-direction:column;gap:5px">${icon('doc', 26)}<span class="dim">Receipt</span></span><span class="thumb" style="width:84px;height:84px;background:none;border:1px dashed #6b6b67">${icon('plus', 24)}</span></div>`)}</div></div>`),

  'connected-assistants': desktop('Settings', `<div class="head"><div><h1>Connected assistants</h1><div class="dim">Use your inventory from Claude, ChatGPT or another assistant.</div></div></div>
    <div class="cols" style="grid-template-columns:1fr 440px"><div class="stack">${card('Connect an assistant', `<div class="dim" style="margin-bottom:12px">Add this address as a connector in the assistant, then sign in and choose what it may do.</div><div style="display:flex;gap:10px"><div class="field grow"><div class="in">https://inventra.example/api/mcp</div></div>${b('Copy', { ic: 'copy', main: true })}</div>`)}
    ${card('Connected', `${row(tile('plug', 'y'), 'Claude', 'Find things, move them and suggest changes. Used today.', b('Disconnect', { small: true }))}${row(tile('plug', 'y'), 'ChatGPT', 'Find things only. Used Dec 28.', b('Disconnect', { small: true }))}`, '<span class="dim">2</span>')}
    ${card('What an assistant can do', `${row(tile('search'), 'Find and answer', 'Where things are, how many, where you bought them')}${row(tile('right'), 'Move a thing right away', 'When you ask, and only one thing and one place fit. You can undo it')}${row(tile('pencil'), 'Suggest everything else', 'Adding, editing and using up wait for you to confirm in Inventra')}`)}</div>
    ${card('In another assistant', `<div class="talk">${me('Where is my drill?')}<p>In the attic at Hillside house. You moved it there today.</p>${me('I bought 12 AA batteries, put them in the utility room')}<p>Ready to add: <b>AA batteries, 12, Utility room</b>. Open Inventra to confirm.</p>${b('Confirm in Inventra', { ic: 'link' })}</div>`, chip('Example'))}</div>`),
};

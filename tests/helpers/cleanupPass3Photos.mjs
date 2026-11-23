import assert from 'node:assert/strict'

export async function verifyPhotos({ send, evaluate, wait, click, viewport, screenshot, shown, text, go }) {
  const tab = async id => {
    const selector = `[data-subsection="${id}"]`
    await wait(`(()=>{
      const item=document.querySelector('${selector}');
      if(!item)return false;
      item.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const r=item.getBoundingClientRect();
      return item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })()`)
    await click(selector)
    await shown(`${selector}[aria-selected=true]`)
  }
  const picker = action => evaluate(`(async()=>{
    const selector=${JSON.stringify(action === 1 ? 'input[type=file][capture=environment]' : 'input[type=file][multiple]')};
    const input=document.querySelector(selector);
    input.addEventListener('click',event=>{event.preventDefault();window.picked=input;},{once:true});
  })()`)
  const files = (names, mime = 'image/png') => evaluate(`(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=500; canvas.height=300;
    const ctx=canvas.getContext('2d');
    const transfer=new DataTransfer();
    for(const [i,name] of ${JSON.stringify(names)}.entries()){
      ctx.fillStyle=['#64798a','#526a59'][i%2]; ctx.fillRect(0,0,500,300);
      ctx.fillStyle='#e4ddd1'; ctx.fillRect(55,55,390,190);
      ctx.fillStyle='#013442'; ctx.font='26px sans-serif'; ctx.fillText(name,90,170);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      transfer.items.add(new File([blob],name,{type:${JSON.stringify(mime)}}));
    }
    window.picked.files=transfer.files;
    window.picked.dispatchEvent(new Event('change',{bubbles:true}));
  })()`)
  await go('building')
  await viewport(1180, 820)
  await tab('photos')
  await text('.audit-photo-gallery', 'No photos assigned')
  await screenshot('empty-photos.png')
  await picker(2)
  await click('.audit-section-actions button:nth-child(2)')
  await files(['unsupported.txt'], 'text/plain')
  await text('.audit-photo-gallery [role=alert]', 'choose a non-empty')
  assert.equal(await evaluate(`Boolean(document.querySelector('dialog[open]'))`), false)
  await picker(2)
  await click('.audit-section-actions button:nth-child(2)')
  await files(['Foundation exterior.png', 'Basement window.png'])
  await text('dialog[open] h2', 'Confirm photos')
  await click('dialog[open] footer button:last-child')
  await wait(`document.querySelectorAll('.audit-photo-gallery button.audit-photo-tile').length===2`)
  const imagesReady = `document.querySelectorAll('.audit-photo-gallery img').length===2 &&
    [...document.querySelectorAll('.audit-photo-gallery img')].every(img=>img.complete && img.naturalWidth>0)`
  await wait(imagesReady).catch(async error => {
    console.error(await evaluate(`[...document.querySelectorAll('.audit-photo-gallery img')].map(img=>({
      source:img.src, width:img.naturalWidth, complete:img.complete, rect:img.getBoundingClientRect().toJSON()
    }))`))
    throw error
  })
  await screenshot('local-photos.png')
  await viewport(1024, 768)
  await screenshot('landscape-photos.png')
  await go('envelope')
  await tab('photos')
  await text('.audit-photo-gallery', 'No photos assigned')
  await picker(1)
  await click('.audit-section-actions button:first-child')
  await files(['Camera picker test.png'])
  await text('dialog[open] h2', 'Confirm photos')
  await click('dialog[open] footer button:first-child')
  await wait(`!document.querySelector('dialog[open]')`)
  await text('.audit-photo-gallery', 'No photos assigned')
  await send('Page.reload', { ignoreCache: true })
  await wait(`document.querySelector('h1')?.textContent==='Envelope'`)
  await go('building')
  await tab('photos')
  await wait(`document.querySelectorAll('.audit-photo-gallery button.audit-photo-tile').length===2`)
  await click('.audit-photo-gallery button.audit-photo-tile')
  await shown('dialog[open] .audit-photo-full')
  await click('dialog[open] footer button:first-child')
  await wait(`document.querySelectorAll('.audit-photo-gallery button.audit-photo-tile').length===1`)
  for (const section of ['job', 'building', 'envelope', 'hvac-dhw', 'testing', 'layout']) {
    await go(section)
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-subsection]')].slice(-2).map(el=>el.dataset.subsection)`), ['photos', 'notes'])
  }
  await tab('photos')
}

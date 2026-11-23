import assert from 'node:assert/strict'
import { connectDesignBrowser } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const id = 'cleanup-pass-3-browser'
const repo = body => evaluate(`(async()=>{
  const {createAuditJob,distributionSchema}=await import('/src/domain/audit/model.ts')
  const {answered}=await import('/src/domain/audit/fields.ts')
  const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts')
  const repository=new IndexedDbAuditRepository()
  try{${body}}finally{repository.close()}
})()`)
const shown = selector => wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)
const text = (selector, value) => wait(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`)
const titles = { job: 'Job', building: 'Building', envelope: 'Envelope', 'hvac-dhw': 'HVAC + DHW', testing: 'Diagnostics & Safety', layout: 'Layout' }
const go = async section => {
  await evaluate(`location.hash='#/jobs/${id}/${section}'`)
  await wait(`document.querySelector('h1')?.textContent===${JSON.stringify(titles[section])}`)
  await shown('.audit-section-actions button:last-child:not(:disabled)')
  await shown('[data-subsection=notes]')
}
const openNotes = async (section, title) => {
  await go(section)
  await click('.audit-section-actions button:last-child')
  await text('dialog[open] h2', `${title} Notes`)
}
const dismiss = async () => {
  await click('dialog[open] footer button')
  await wait(`!document.querySelector('dialog[open]')`)
}
try {
  await send('Runtime.enable')
  await viewport(1180, 820)
  await repo(`const job=createAuditJob();
    job.id='${id}'; const duct=distributionSchema.create(); duct.notes=answered('Supply ducts in unconditioned attic.');
    job.distributionSystems.push(duct);
    const old=await repository.get(job.id); if(old) await repository.delete(old.id,old.revision);
    await repository.create(job);`)
  await evaluate(`Object.keys(localStorage).filter(key=>key.includes('${id}')).forEach(key=>localStorage.removeItem(key))`)
  await openNotes('building', 'Building')
  await screenshot('building-notes.png')
  await evaluate(`document.querySelector('dialog[open] details').open=true`)
  await evaluate(`document.querySelector('dialog[open] details[open] textarea').focus()`)
  await evaluate(`(()=>{
    const prototype=IDBObjectStore.prototype;
    const put=prototype.put;
    prototype.put=function(...args){
      if(this.name==='jobs' && args[0].contextualNotes?.length)throw new Error('Test: note storage unavailable');
      return put.apply(this,args)
    };
    window.restoreNoteSave=()=>{prototype.put=put};
  })()`)
  await send('Input.insertText', { text: 'Measured from saved Home Layout.' })
  await text('dialog[open] [role=alert]', 'Audit storage operation failed')
  assert.equal(await evaluate(`document.querySelector('dialog[open] details[open] textarea').value`), 'Measured from saved Home Layout.')
  await evaluate('window.restoreNoteSave()')
  await click('dialog[open] [role=alert] button')
  await text('dialog[open] [role=status]', 'Notes saved')
  await dismiss()
  assert.ok(await repo(`return (await repository.get('${id}')).contextualNotes.some(n=>JSON.stringify(n).includes('Measured from saved Home Layout.'));`))
  await openNotes('hvac-dhw', 'HVAC + DHW')
  await evaluate(`[...document.querySelectorAll('dialog[open] details')].find(d=>d.textContent.trim().startsWith('Distribution')).open=true`)
  await wait(`[...document.querySelectorAll('dialog[open] details[open] textarea')].some(t=>t.value.includes('Supply ducts'))`)
  await screenshot('hvac-notes.png')
  await dismiss()
  await openNotes('envelope', 'Envelope')
  await screenshot('envelope-notes.png')
  await viewport(820, 1180)
  await screenshot('portrait-notes.png')
  await dismiss()
  if (process.argv.includes('--photos')) {
    const { verifyPhotos } = await import('./helpers/cleanupPass3Photos.mjs')
    await verifyPhotos({ send, evaluate, wait, click, viewport, screenshot, shown, text, go })
  }
  for (const [width, height] of [[1180, 820], [1024, 768], [820, 1180], [768, 1024]]) {
    await viewport(width, height)
    assert.equal(await evaluate('document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth'), true)
  }
  assert.deepEqual(failures, [])
  console.log('Cleanup Pass 3 tablet browser checks passed.')
} catch (error) {
  console.error(await evaluate('document.body.innerText.slice(-1800)'), failures)
  throw error
} finally {
  await close()
}

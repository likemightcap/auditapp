import assert from 'node:assert/strict'
import { connectDesignBrowser, origin } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const url = `${origin}/tests/fixtures/audit-review.html`
const configured = '#/jobs/configured-review-fixture'
const text = (selector, match) => wait(`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(match)})`)
try {
  await send('Runtime.enable')
  await viewport(1180, 820)
  await send('Page.navigate', { url: `${origin}/audit.html` })
  await wait(`Boolean(document.querySelector('.audit-shell'))`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype('unconfigured-review-example'))`)
  await evaluate(`location.hash='#/jobs/unconfigured-review-example/review'`)
  // A new job without an assigned template is checked against the local default profile.
  await text('.audit-review-overall', 'no audit template assigned')
  assert.equal(await evaluate(`document.querySelector('[aria-label="Completion actions"] button').disabled`), true, 'Open requirements block completion')
  await screenshot('review-unconfigured.png')
  await send('Page.navigate', { url: `${url}${configured}/review` })
  await text('.audit-review-overall', 'Development fixture only')
  await evaluate(`(async()=>{
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const repo=new IndexedDbAuditRepository({databaseName:'audit-app-audit-records-test-review'});
    try {
      const job=await repo.get('configured-review-fixture');
      if(job.status==='complete'||job.building.yearBuilt.state!=='unanswered'){
        job.status='draft'; job.building.yearBuilt={state:'unanswered'};
        await repo.save(job);
      }
    } finally { repo.close() }
  })()`)
  await send('Page.reload', { ignoreCache: true })
  await wait(`document.querySelector('.audit-review-overall [role=progressbar]')?.getAttribute('aria-valuenow')==='50'`)
  for (const [width, height] of [[1024, 768], [768, 1024], [1180, 820], [820, 1180]]) {
    await viewport(width, height)
    assert.equal(await evaluate(`(()=> {
      const panel = document.querySelector('.audit-workspace');
      return document.documentElement.scrollHeight === innerHeight &&
        document.documentElement.scrollWidth === innerWidth && panel.scrollHeight > panel.clientHeight &&
        document.querySelectorAll('.audit-review-section').length === 6;
    })()`), true)
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('[role=progressbar]')].map(e=>e.getAttribute('aria-valuenow'))`), ['50', '50'])
    if (width === 1180 || width === 820) await screenshot(`review-configured-${width > height ? 'landscape' : 'portrait'}.png`)
  }
  const requiredFilter = '[aria-label="Filter findings"] button:nth-child(2)'
  await evaluate(`document.querySelector('${requiredFilter}').scrollIntoView({block:'center'})`)
  await click(requiredFilter)
  assert.equal(await evaluate(`document.querySelector('${requiredFilter}').getAttribute('aria-pressed')`), 'true')
  await evaluate(`document.querySelector('[data-category="required"] a').scrollIntoView({block:'center'})`)
  await click('[data-category="required"] a')
  await wait(`document.activeElement?.closest('[data-field-id="/building/yearBuilt"]') !== null`)
  await text('[data-field-id="/building/yearBuilt"]', 'Required, unanswered')
  assert.equal(await evaluate(`document.querySelector('[data-subsection="general"] [data-state="incomplete"]') !== null`), true)
  await screenshot('review-required-field.png')
  // Commit a valid observation through the isolated repository; never touch the regular audit database.
  await evaluate(`(async()=>{
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const {answered}=await import('/src/domain/audit/fields.ts');
    const repo=new IndexedDbAuditRepository({databaseName:'audit-app-audit-records-test-review'});
    try{const job=await repo.get('configured-review-fixture');job.building.yearBuilt=answered(1990);await repo.save(job)}finally{repo.close()}
  })()`)
  await send('Page.navigate', { url: `${url}?stage=readiness${configured}/review` })
  await text('.audit-review-overall', 'Ready for review')
  const action = '[aria-label="Completion actions"] button:first-of-type'
  await evaluate(`document.querySelector('${action}').scrollIntoView({block:'center'})`)
  await click(action)
  await click(action)
  await text('.audit-review-overall', 'Locally completed')
  const timeOrigin = await evaluate('performance.timeOrigin')
  await send('Page.reload', { ignoreCache: true })
  await wait(`performance.timeOrigin!==${timeOrigin}`)
  await text('.audit-review-overall', 'Locally completed')
  await evaluate(`document.querySelector('${action}').scrollIntoView({block:'center'})`)
  await click(action)
  await click(action)
  await text('[aria-label="Completion actions"] button', 'Complete audit')
  await evaluate(`(async()=>{
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const repo=new IndexedDbAuditRepository({databaseName:'audit-app-audit-records-test-review'});
    try{const job=await repo.get('configured-review-fixture');job.building.yearBuilt={state:'unanswered'};await repo.save(job)}finally{repo.close()}
  })()`)
  assert.deepEqual(failures, [])
  console.log('PASS: four tablet viewports, shared progress, filters, field resolution, local completion, reload and reopen')
} finally { await close() }

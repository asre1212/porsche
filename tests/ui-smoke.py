from playwright.sync_api import sync_playwright
import sys,os
from pathlib import Path
url=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:8706/'
if url.startswith('http://127.0.0.1:'):
 from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
 from threading import Thread
 import functools
 class Handler(SimpleHTTPRequestHandler):
  def log_message(self,*args):pass
 server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=Path(__file__).resolve().parents[1]/'public'))
 Thread(target=server.serve_forever,daemon=True).start()
 url='http://127.0.0.1:'+str(server.server_port)+'/'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROME_EXECUTABLE'),args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'])
 ctx=b.new_context(viewport={'width':1366,'height':940},ignore_https_errors=True)
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(url,timeout=50000);page.locator('#app').wait_for(state='visible',timeout=18000)
 def txt(sel):return page.locator(sel).inner_text()
 print('default',txt('#vehicle-title'),txt('#market-value'),txt('#grade'),txt('#counter'),txt('#comp-count'))
 assert txt('#market-value').startswith('$')
 assert page.locator('#vehicle-entry').is_hidden()
 assert page.locator('#comps').is_hidden() and page.locator('#outlook').is_hidden()
 assert page.locator('#horizons .year-values > div').count()==3
 page.get_by_text('Value ranges & assumptions',exact=True).click()
 assert page.locator('#outlook tbody tr').count()==3 and page.locator('#outlook').is_visible()
 page.get_by_text('Value ranges & assumptions',exact=True).click()
 page.locator('.fold summary').filter(has_text='Comparable sales').first.focus()
 page.keyboard.press('Enter');assert page.locator('#comps').is_visible()
 page.keyboard.press('Enter');assert page.locator('#comps').is_hidden()

 page.locator('#url').fill('https://example.com/not-a-finder-listing');page.locator('#import-btn').click();page.wait_for_selector('#import-status.error');assert 'Finder' in txt('#import-status')
 page.get_by_role('button',name='Examples',exact=True).click()
 page.locator('#example').select_option('EKNG6K');assert 'Carrera S' in txt('#vehicle-title')
 page.get_by_role('button',name='Manual entry',exact=True).click()
 page.locator('#ask').fill('24000');assert txt('#grade').startswith('Good')
 page.locator('#ask').fill('400000');assert txt('#grade').startswith('Bad')
 page.get_by_text('Factory options & MSRP',exact=True).click()
 page.locator('#custom-option').fill('Special-order sample');page.locator('#add-option').click()
 assert 'Special-order sample' in txt('#extras')
 page.locator('#sticker').fill('150000');assert txt('#total-msrp')=='$150,000'
 page.locator('#option-query').fill('wheel');assert page.locator('#option-list label').count()>0
 page.get_by_text('Sale records',exact=True).first.click()
 page.locator('#archive-query').fill('Targa');assert page.locator('#archive-table tbody tr').count()>0
 page.get_by_text('Method',exact=True).click();page.get_by_text('Trial results',exact=True).click();assert 'Median absolute error' in txt('#model-info')
 page.get_by_text('Appraisal',exact=True).click();page.locator('#family').select_option('718');page.locator('#year').select_option('2023');page.locator('#trim').select_option('Boxster GTS 4.0')
 assert txt('#base-msrp')=='$92,400';assert txt('#market-value')=='Awaiting evidence'
 page.get_by_role('button',name='Examples',exact=True).click()
 page.locator('#example').select_option('3KLVVM');page.set_viewport_size({'width':390,'height':844})
 page.evaluate('scrollTo(0,0)')
 w=page.evaluate('({screen:innerWidth,body:document.documentElement.scrollWidth})');print('width',w);assert w['body']==w['screen']
 # Verify all examples can be selected and explain any abstentions.
 for id in page.locator('#example option').evaluate_all('(els)=>els.map(x=>x.value).filter(Boolean)'):
  page.locator('#example').select_option(id);assert txt('#vehicle-title') and (txt('#market-value').startswith('$') or txt('#market-value')=='Awaiting evidence')
 # Verify retained app, records and valuation in offline mode.
 page.evaluate('navigator.serviceWorker.ready');page.reload();page.wait_for_function('!!navigator.serviceWorker.controller')
 ctx.set_offline(True);page.reload();page.locator('#app').wait_for(state='visible')
 page.get_by_role('button',name='Examples',exact=True).click()
 page.locator('#example').select_option('3KLVVM');assert page.locator('#outlook tbody tr').count()==3
 print('offline',txt('#market-value'),txt('#counter'))
 # Exercise actual UI and cached application with the browser network disabled.
 finder='https://finder.porsche.com/us/en-US/details/'
 def import_id(page, id):
  page.get_by_role('button',name='Finder link',exact=True).click()
  page.locator('#url').fill(finder+id)
  page.locator('#import-btn').click()
  page.wait_for_function("document.getElementById('import-btn').disabled === false")
 import_id(page,'NKP4DV')
 assert 'Historical Finder snapshot' in txt('#source-note')
 page.get_by_role('button',name='Manual entry',exact=True).click()
 page.get_by_text('Condition & price adjustments',exact=True).click()
 assert 'WP0CA2A81PS205125' in txt('#import-facts')
 assert (page.locator('#ask').input_value(),page.locator('#miles').input_value())==('69645','17493')
 page.get_by_text('Factory options & MSRP',exact=True).click()
 assert '11 options selected' in txt('#msrp-note')
 assert '2026-12-04' in txt('#source-note')
 page.reload();page.locator('#app').wait_for(state='visible')
 assert 'Historical Finder snapshot' in txt('#source-note') and page.locator('#ask').input_value()=='69645'
 import_id(page,'ABC123')
 assert 'internet connection' in txt('#import-status') and page.locator('#use-snapshot').is_hidden()
 import_id(page,'WK356D')
 assert page.locator('#use-snapshot').is_visible() and page.locator('#ask').input_value()=='69645'
 page.locator('#use-snapshot').click()
 assert 'Unlisted' in txt('#source-note') and page.locator('#ask').input_value()=='120254'
 # Verify upstream responses via deterministic interception, including a fresh
 # price, rate limit on the next visit, explicit 410 and an unlisted live page.
 ctx2=b.new_context(viewport={'width':390,'height':844},ignore_https_errors=True,service_workers='block')
 second=ctx2.new_page();second.on('pageerror',lambda e:errors.append(str(e)))
 second.goto(url);second.locator('#app').wait_for(state='visible')
 import json
 fixtures=json.loads((Path(__file__).parent/'fixtures/finder-pages.json').read_text())
 details=next(row['text'] for row in fixtures if row['id']=='EKNG6K')
 unlisted=next(row['text'] for row in fixtures if row['id']=='WK356D')
 response={'status':200,'body':details.replace('144,989','143,000')}
 second.route('https://r.jina.ai/**',lambda route:route.fulfill(status=response['status'],body=response['body'],content_type='text/plain',headers={'Access-Control-Allow-Origin':'*'}))
 import_id(second,'EKNG6K')
 assert 'Finder import' in second.locator('#source-note').inner_text()
 assert 'porsche-911-carrera-s-preowned-EKNG6K' in second.locator('#url').input_value()
 assert second.locator('#ask').input_value()=='143000'
 response.update(status=429,body='')
 second.reload();second.locator('#app').wait_for(state='visible')
 import_id(second,'EKNG6K')
 assert 'Historical Finder snapshot' in second.locator('#source-note').inner_text()
 assert second.locator('#ask').input_value()=='143000'
 import_id(second,'NKP4DV')
 assert second.locator('#ask').input_value()=='69645'
 response.update(status=410)
 import_id(second,'EKNG6K')
 assert second.locator('#use-snapshot').is_visible() and second.locator('#ask').input_value()=='69645'
 response.update(status=429)
 import_id(second,'EKNG6K')
 assert second.locator('#use-snapshot').is_visible() and second.locator('#ask').input_value()=='69645'
 response.update(status=200,body=unlisted)
 import_id(second,'WK356D')
 assert second.locator('#use-snapshot').is_visible() and second.locator('#ask').input_value()=='69645'
 second.locator('#use-snapshot').click()
 assert 'Unlisted' in second.locator('#source-note').inner_text() and second.locator('#ask').input_value()=='120254'
 response.update(status=503,body='')
 import_id(second,'NKKV79')
 assert second.locator('#ask').input_value()=='140049' and second.locator('#miles').input_value()=='9686'
 assert 'snapshot' in second.locator('#source-note').inner_text().lower()
 import_id(second,'ABC123')
 assert 'ABC123' in second.locator('#import-status').inner_text()
 assert second.locator('#vehicle-results').is_hidden() and second.locator('#open-finder').is_visible()
 assert second.locator('#paste-form').is_hidden()
 second.locator('#restore-car').click()
 assert second.locator('#vehicle-results').is_visible() and second.locator('#ask').input_value()=='140049'
 print('Passed reader outage, Sacramento snapshot and stale appraisal regression.')
 print('Passed historical Finder recovery, unknown ID, device cache, rate limit and sold/unlisted cases.')
 print('page errors',errors);assert not errors
 b.close()

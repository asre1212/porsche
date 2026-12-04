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

 page.locator('#url').fill('https://example.com/not-a-finder-listing');page.locator('#import-btn').click();page.wait_for_selector('#import-status.error');assert 'Finder' in txt('#import-status')
 page.locator('#example').select_option('EKNG6K');assert 'Carrera S' in txt('#vehicle-title')
 page.locator('#ask').fill('24000');assert txt('#grade').startswith('Good')
 page.locator('#ask').fill('400000');assert txt('#grade').startswith('Bad')
 page.get_by_text('Options & original sticker',exact=True).click()
 page.locator('#custom-option').fill('Special-order sample');page.locator('#add-option').click()
 assert 'Special-order sample' in txt('#extras')
 page.locator('#sticker').fill('150000');assert txt('#total-msrp')=='$150,000'
 page.locator('#option-query').fill('wheel');assert page.locator('#option-list label').count()>0
 page.get_by_text('Sale records',exact=True).first.click()
 page.locator('#archive-query').fill('Targa');assert page.locator('#archive-table tbody tr').count()>0
 page.get_by_text('Method',exact=True).click();assert 'Median absolute error' in txt('#model-info')
 page.get_by_text('Appraisal',exact=True).click();page.locator('#family').select_option('718');page.locator('#year').select_option('2023');page.locator('#trim').select_option('Boxster GTS 4.0')
 assert txt('#base-msrp')=='$92,400';assert txt('#market-value')=='Awaiting evidence'
 page.locator('#example').select_option('3KLVVM');page.set_viewport_size({'width':390,'height':844})
 page.evaluate('scrollTo(0,0)')
 w=page.evaluate('({screen:innerWidth,body:document.documentElement.scrollWidth})');print('width',w);assert w['body']==w['screen']
 # Verify all examples can be selected and explain any abstentions.
 for id in page.locator('#example option').evaluate_all('(els)=>els.map(x=>x.value).filter(Boolean)'):
  page.locator('#example').select_option(id);assert txt('#vehicle-title') and (txt('#market-value').startswith('$') or txt('#market-value')=='Awaiting evidence')
 # Verify retained app, records and valuation in offline mode.
 page.evaluate('navigator.serviceWorker.ready');page.reload();page.wait_for_function('!!navigator.serviceWorker.controller')
 ctx.set_offline(True);page.reload();page.locator('#app').wait_for(state='visible')
 page.locator('#example').select_option('3KLVVM');assert page.locator('#outlook tbody tr').count()==3
 print('offline',txt('#market-value'),txt('#counter'));print('page errors',errors);assert not errors
 b.close()

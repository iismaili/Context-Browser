import json
from pathlib import Path
import sqlite3
import threading
import time
import tempfile
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from unittest.mock import patch

import answer_pages as ap
import passages
import comparison
import page_question
import relevance
import summary

ROWS=[dict(tag='h2',title='',text='Amasra Salatası'),
      dict(tag='p',title='Amasra Salatası',text='Amasra Salatası çok çeşitli yeşillikle yapılır.'),
      dict(tag='h2',title='',text='Pumpum Çorbası')]
REQUEST=dict(question="Bartın'da ne yenir",topic='Yöresel mutfak',title='Bartın mutfağı',
             url='https://a.example/x',snippet='')


def refuse(url):
    raise ValueError('curl 22')


class AnswerPages(unittest.TestCase):
    def test_only_names_written_on_the_page_are_returned(self):
        with patch.object(ap,'answers',return_value=['-Amasra Salatası','Hayali Yemek','Example']), \
             patch.object(ap,'judge_batches'):
            result=ap.read_answers(*REQUEST.values(),read=lambda url:(url,ROWS))
        self.assertEqual([a['label'] for a in result['answers']],['Amasra Salatası'])
        self.assertEqual(result['source'],'page')

    def test_site_names_are_not_answers(self):
        self.assertTrue(ap.is_site('Tripadvisor','tripadvisor.com.tr'))
        self.assertFalse(ap.is_site('Amasra Sofrası','tripadvisor.com.tr'))

    def test_snippet_is_used_when_the_site_refuses(self):
        text='Bartın yemekleri arasında Amasra Salatası ve Pumpum Çorbası öne çıkar.'
        source,page=ap.load('t','https://a.example/',text,refuse)
        self.assertEqual((source,page['rows'][0]['text']),('snippet',text))
        with self.assertRaises(ValueError):
            ap.load('t','https://a.example/','kısa',refuse)

    def test_excerpt_alone_cannot_add_a_branch_member(self):
        with patch.object(ap,'answers') as model:
            result=ap.read_answers('Uzay','Gezegenler','Liste','https://a.example/',
                                   'Güneş sistemindeki en ilginç gök cisimleri listesi',read=refuse)
        model.assert_not_called()
        self.assertEqual(result,dict(answers=[],source='snippet',points=[]))

    def test_headings_survive_a_long_page(self):
        rows=[dict(tag='p',title='',text='x '*400) for _ in range(12)]+ROWS
        chosen=ap.select(dict(rows=rows),"Bartın'da ne yenir",'')
        self.assertIn('Pumpum Çorbası',[r['text'] for r in chosen])
        self.assertLessEqual(sum(len(r['text']) for r in chosen),ap.TEXT)

    def test_request_limits(self):
        self.assertEqual(ap.parse(json.dumps(REQUEST)),REQUEST)
        for change in (dict(url='file:///etc/passwd'),dict(question=' '),dict(title='x'*301),dict(extra=1)):
            with self.assertRaises(ValueError):
                ap.parse(json.dumps({**REQUEST,**change}))

    def test_service_refuses_web_pages(self):
        server=ThreadingHTTPServer(('127.0.0.1',0),ap.Handler)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        port=server.server_port

        def post(method='POST',body=json.dumps(REQUEST),**headers):
            c=HTTPConnection('127.0.0.1',port,timeout=5)
            c.request(method,'/health' if method=='GET' else '/answers',body,{'Content-Type':'application/json',**headers})
            r=c.getresponse()
            body=r.status,json.loads(r.read())
            c.close()
            return body

        done=dict(answers=[dict(label='A',quote='A')],source='page')
        with patch.object(ap,'HOST',f'127.0.0.1:{port}'),patch.object(ap,'cached_answers',return_value=done):
            self.assertEqual(post(),(200,done))
            self.assertEqual(post(Origin='https://evil.example')[0],403)
            self.assertEqual(post(Host='evil.example')[0],403)
            for ready in (True,False):
                with patch.object(ap,'model_ready',return_value=ready):
                    self.assertEqual(post('GET',body=None),(200,dict(model=ready)))
            self.assertEqual(post('GET',body=None,Host='evil.example')[0],403)
            with patch.object(ap,'urlopen',side_effect=OSError):
                self.assertFalse(ap.model_ready())
            with patch.object(ap,'forget_answers') as forget:
                self.assertEqual(post('DELETE',Origin='https://evil.example')[0],403)
                self.assertEqual(post('DELETE',body='{')[0],400)
                forget.assert_not_called()
                self.assertEqual(post('DELETE')[0],200)
                forget.assert_called_with(REQUEST)
                self.assertEqual(post('DELETE',body=None)[0],200)
                forget.assert_called_with(None)

    def test_answers_are_kept_for_a_week(self):
        done=dict(answers=[],source='page')
        with tempfile.TemporaryDirectory() as folder, patch.object(ap,'CACHE',Path(folder)), \
                patch.object(ap,'read_answers',return_value=done) as read:
            ap.cached_answers(REQUEST)
            for days,reads in ((6,1),(8,2)):
                db=sqlite3.connect(Path(folder)/'research.sqlite')
                with db:
                    db.execute('UPDATE cache SET ts=?',(time.time()-days*86400,))
                db.close()
                ap.cached_answers(REQUEST)
                self.assertEqual(read.call_count,reads)

    def test_forgetting_one_page_or_everything(self):
        done=dict(answers=[],source='page')
        other={**REQUEST,'url':'https://b.example/'}
        with tempfile.TemporaryDirectory() as folder, patch.object(ap,'CACHE',Path(folder)), \
                patch.object(ap,'read_answers',return_value=done) as read:
            for request in (REQUEST,other,REQUEST):
                ap.cached_answers(request)
            self.assertEqual(read.call_count,2)
            ap.forget_answers(REQUEST)
            ap.cached_answers(other)
            self.assertEqual(read.call_count,2)
            ap.cached_answers(REQUEST)
            self.assertEqual(read.call_count,3)
            ap.forget_answers()
            ap.cached_answers(other)
            self.assertEqual(read.call_count,4)

    def test_page_text_is_kept_and_forgotten_with_its_answers(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(ap,'CACHE',Path(folder)), \
                patch.object(ap,'read_page',return_value=('https://a.example/',ROWS)) as read:
            for _ in range(2):
                final,rows=ap.stored_page(REQUEST['url'])
            self.assertEqual((final,rows[0]['text'],read.call_count),('https://a.example/',ROWS[0]['text'],1))
            ap.forget_answers(REQUEST)
            ap.stored_page(REQUEST['url'])
            self.assertEqual(read.call_count,2)


class PageQuestion(unittest.TestCase):
    PAGES=[[dict(tag='p',title='Kızılkum Plajı',text='Kızılkum Plajı, Bartın merkezine sadece 25 kilometre uzaklıkta yer alan bir plajdır.')],
           [dict(tag='p',title='Bartın',text='Bartın, Karadeniz kıyısında yer alan ve ormanlarıyla bilinen küçük bir ildir.')]]
    ASKED='Kızılkum Plajı Bartın merkezine kaç kilometre?'

    def reply(self,text,asked=ASKED):
        return page_question.answer(asked,self.PAGES,lambda *_:dict(alinti='1',cumle='',bilgi='',yanit=text))

    def test_a_checked_answer_names_its_page(self):
        done=self.reply('Kızılkum Plajı Bartın merkezine 25 kilometre uzaklıktadır.')
        self.assertIn('25 kilometre',done['answer'])
        self.assertEqual(done['passages'][0]['page'],0)
        self.assertIn(done['passages'][0]['text'],self.PAGES[0][0]['text'])

    def test_unbacked_answers_are_withheld(self):
        for text in ('Kızılkum Plajı Bartın merkezine 40 kilometre uzaklıktadır.',
                     'Kızılkum Plajı Bartın merkezine 25 dakika uzaklıktadır.',
                     'Kızılkum Plajı Bartın merkezine 25.25 kilometre uzaklıktadır.',
                     'Bu bilgi alıntılarda verilmemiştir.'):
            done=self.reply(text)
            self.assertEqual(done['answer'],'',text)
            self.assertEqual(done['passages'][0]['page'],0)
        # The number is on the page, but it does not count years.
        self.assertEqual(self.reply('Kızılkum Plajı 25 yaşındadır.','Kızılkum Plajı kaç yaşında?')['answer'],'')

    def test_nothing_shared_means_no_model_call(self):
        self.assertEqual(page_question.answer('Mars kaç derece?',self.PAGES,lambda *_:self.fail()),dict(answer='',passages=[]))

    def test_request_limits(self):
        page=dict(title='t',url='https://a.example/',snippet='')
        good=dict(question='q?',pages=[page])
        self.assertEqual(page_question.parse(json.dumps(good)),good)
        for bad in (dict(good,question=' '),dict(good,pages=[]),dict(good,pages=[page]*21),dict(good,more=1),
                    dict(good,pages=[dict(page,url='file:///etc/passwd')]),dict(good,pages=[dict(page,extra=1)])):
            with self.assertRaises(ValueError):
                page_question.parse(json.dumps(bad))


class Comparison(unittest.TestCase):
    """Tables are read by code; from sentences the model only picks a number."""
    PHONES=['iPhone 15','Galaxy S24']

    @staticmethod
    def page(title,*rows):
        return dict(title=title,rows=[dict(tag=tag,title='',text=text) for tag,text in rows])

    def compare(self,options,criteria,pages,infer=None):
        result=comparison.compare(options,criteria,pages,infer or (lambda *_:self.fail('model called')))
        return {c:[cell and cell['value'] for cell in row] for c,row in zip(result['criteria'],result['cells'])}

    def test_columns_of_a_table_follow_the_options(self):
        page=self.page('x',('tr','Ölçüt | Samsung Galaxy S24 | Apple iPhone 15 | Fark'),('tr','pil ömrü | 4000 mAh | 3349 mAh | +651'),
                       ('tr','RAM | 8 GB | 6 GB | +2'),('tr','ağırlık | 167 g | 171 g | -4'),('tr','radyo | Yok | - | '))
        self.assertEqual(self.compare(self.PHONES,['ağırlık','pil'],[page]),{'ağırlık':['171 g','167 g'],'pil':['3349 mAh','4000 mAh']})
        found=self.compare(self.PHONES,[],[page])
        self.assertEqual(list(found),['pil ömrü','RAM','ağırlık'])

    def test_options_may_be_the_rows(self):
        page=self.page('x',('tr','İçecek | Kafein | Demleme'),('tr','Espresso | 80 mg | 30 sn'),('tr','Yeşil çay | 30 mg | 2 dk'),
                       ('tr','Siyah çay | 50 mg | 4 dk'),('tr','Kola | 40 mg | -'))
        self.assertEqual(self.compare(['Yeşil çay','Siyah çay'],['kafein'],[page]),{'kafein':['30 mg','50 mg']})

    def test_a_longer_name_is_another_option(self):
        which=comparison.which
        self.assertEqual(which('Apple iPhone 15 Pro Max',self.PHONES),[])
        self.assertEqual(which("iPhone 15'in ekranı",self.PHONES),[0])
        self.assertEqual(which('Ön lisans iki yıldır',['Ön lisans','Lisans']),[0])
        self.assertEqual(which('Yüksek lisans iki yıldır',['Ön lisans','Lisans']),[])
        self.assertEqual(which('elektrik motoru',['Hibrit','Elektrikli']),[])
        self.assertEqual(which('javascript öğren',['Python','Java']),[])

    def test_sentences_are_cut_between_the_options(self):
        page=self.page('x',('p',"Yaş maya buzdolabında iki hafta dayanır, kuru maya kapalı ambalajında aylarca bozulmadan kalır."),
                       ('p','Yaş maya, kuru mayaya göre hamuru daha hızlı kabartır.'),('p','Yaş maya ve kuru maya ekmek yapımında kullanılır.'))
        said=[(p['owners'],p['text']) for p in comparison.parts([page],['Yaş maya','Kuru maya'])]
        self.assertEqual(said,[([0],'Yaş maya buzdolabında iki hafta dayanır'),([1],'kuru maya kapalı ambalajında aylarca bozulmadan kalır.'),
                               ([0],'Yaş maya, kuru mayaya göre hamuru daha hızlı kabartır.')])

    def test_a_cell_is_the_words_of_the_page_or_empty(self):
        page=self.page('x',('p','Yaş maya buzdolabında iki hafta dayanır, kuru maya aylarca bozulmadan kalır.'))
        pick=lambda *_:dict(o1='1',o2='1')
        found=self.compare(['Yaş maya','Kuru maya'],['raf ömrü','fiyat'],[page],pick)
        self.assertEqual(found['raf ömrü'],['Yaş maya buzdolabında iki hafta dayanır','Kuru maya aylarca bozulmadan kalır.'])
        dated=self.page('x',('p','Kuru maya alırken son kullanma tarihi kontrol edilmeli.'))
        self.assertEqual(self.compare(['Yaş maya','Kuru maya'],['kullanım miktarı'],[dated],pick),{'kullanım miktarı':[None,None]})
        # The model picked a sentence without any price.
        self.assertEqual(found['fiyat'],[None,None])

    def test_a_labelled_line_needs_no_choice_of_the_model(self):
        page=self.page('x',('li','Şablon: React / JSX kullanır. Vue / HTML benzeri şablon kullanır.'),
                       ('li','Çatı: React / Next.js seçilir. Vue / Nuxt yaygın seçenektir.'),('li','Mobil: React / Native ile yapılır. Vue / resmî karşılığı yoktur.'))
        found=self.compare(['React','Vue'],[],[page],lambda _,data,__:{k:'yok' for k in data['olcutler']})
        self.assertEqual(found['Şablon'],['JSX kullanır.','HTML benzeri şablon kullanır.'])
        self.assertEqual(list(found),['Şablon','Çatı','Mobil'])

    def test_request_limits(self):
        page=dict(title='t',url='https://a.example/',snippet='')
        good=dict(options=['a1','b1'],criteria=[],pages=[page])
        self.assertEqual(comparison.parse(json.dumps(good)),good)
        for change in (dict(options=['a1']),dict(options=['a1','A1']),dict(options=list('abcde')),dict(options=['a1','?']),
                       dict(criteria=['x'*61]),dict(criteria=['x1']*9),dict(pages=[]),dict(pages=[dict(page,url='file:///x')]),dict(extra=1)):
            with self.assertRaises(ValueError):
                comparison.parse(json.dumps({**good,**change}))


class Relevance(unittest.TestCase):
    RESULTS=[dict(title=t,url='https://a.example/',snippet='') for t in ('Deprem','Çapak','Hale')]

    def off(self,*verdicts):
        return relevance.off_topic('Deprem nasıl oluşur',self.RESULTS,lambda *_:dict(zip('123',verdicts)))

    def test_only_a_clear_no_rejects(self):
        self.assertEqual(self.off('evet','hayır','genel'),[1])
        self.assertEqual(self.off(),[])

    def test_a_search_is_never_emptied(self):
        self.assertEqual(self.off('hayır','hayır','hayır'),[])

    def test_positions_continue_across_batches(self):
        off=relevance.off_topic('q',self.RESULTS*3,lambda _s,data,_f:{k:'hayır' if k=='2' else 'evet' for k in data['sonuclar']})
        self.assertEqual(off,[1,6])

    def test_request_limits(self):
        good=dict(question='q',results=self.RESULTS)
        self.assertEqual(relevance.parse(json.dumps(good)),good)
        for bad in (dict(question=''),dict(results=[]),dict(results=self.RESULTS*7),dict(extra=1),dict(results=[{}])):
            with self.assertRaises(ValueError):
                relevance.parse(json.dumps({**good,**bad}))


class Passages(unittest.TestCase):
    ROWS=[dict(tag='li',title='',text='Български'),
          dict(tag='h2',title='3. Kivi',text='3. Kivi'),
          dict(tag='p',title='3. Kivi',text='Bir adet kivi günlük ihtiyacın tamamını karşılar. Kışın çok bulunur.'),
          dict(tag='h2',title='Limon ve portakal',text='Limon ve portakal'),
          dict(tag='p',title='Limon ve portakal',text='Portakal suyu bekletilmeden içilen ekşi bir içecektir.')]

    def test_the_sentence_under_the_heading_explains_a_name(self):
        rows=passages.body(self.ROWS)
        self.assertEqual(passages.explain_all(['Kivi','Limon'],rows)['Kivi'],
                         'Bir adet kivi günlük ihtiyacın tamamını karşılar. Kışın çok bulunur.')
        # A heading about two names does not say which one its text describes.
        self.assertEqual(passages.explain_all(['Limon','Portakal'],rows)['Limon'],'')

    def test_menus_before_the_text_are_left_out(self):
        self.assertNotIn('Български',[r['text'] for r in passages.body(
            [*self.ROWS,dict(tag='p',title='',text='x'*80)])])

    def test_a_long_passage_is_cut_at_a_word(self):
        text=passages.shorten('kelime '*60)
        self.assertLessEqual(len(text),passages.LIMIT)
        self.assertTrue(text.endswith('kelime'))

    def test_only_sentences_the_model_calls_answers_are_points(self):
        rows=[dict(tag='p',title='',text='Fotosentez, bitkilerin ışıkla besin ürettiği süreçtir. '
                                         'Fotosentez konusu altıncı sınıfta uzun uzun işlenir.')]
        found=passages.points('Fotosentez nedir',rows,lambda _,data,__:{
            k:'yanıt' if 'süreçtir' in s else 'ilgili' for k,s in data['cumleler'].items()})
        self.assertEqual(found,['Fotosentez, bitkilerin ışıkla besin ürettiği süreçtir.'])

    def test_numbers_and_titles_do_not_end_a_sentence(self):
        self.assertEqual(len(passages.sentences('Padişah olan II. Murad sakindi. Dr. Ali geldi.')),2)

    def test_a_longer_name_does_not_explain_a_shorter_one(self):
        rows=[dict(tag='p',title='',text='Eternal Sunshine unutmak isteyen iki insanı anlatan bir filmdir.')]
        self.assertEqual(passages.explain_all(['Sunshine','Eternal Sunshine'],rows)['Sunshine'],'')

    def test_credits_and_authors_are_not_answers(self):
        rows=[dict(tag='h3',title='Ajan Köpek, Lou Treleaven',text='Ajan Köpek, Lou Treleaven'),
              dict(tag='p',title='',text='yemekblogu'),dict(tag='li',title='',text='bir-site.com')]
        self.assertEqual(len(passages.body(rows)),1)
        names=['Ajan Köpek','Lou Treleaven','Kuymak','Kuymak Tarifi']
        self.assertEqual([n for n in names if passages.repeats(n,rows,names)],['Lou Treleaven','Kuymak Tarifi'])

    def test_section_titles_are_not_answers(self):
        self.assertTrue(passages.heading('Fotosentez nasıl gerçekleşir?','Fotosentez nedir'))
        self.assertTrue(passages.heading('Yapay Zekâ','Yapay zekâ nedir'))
        self.assertFalse(passages.heading('Amasra Salatası',"Bartın'da ne yenir"))

    def test_class_words_next_to_their_members_are_not_answers(self):
        self.assertTrue(passages.generic('çorba',['çorba','Pumpum Çorbası']))
        self.assertFalse(passages.generic('Kuymak',['Kuymak','Pumpum Çorbası']))


class Summary(unittest.TestCase):
    ITEMS=[dict(label='Pumpum Çorbası',text='Pumpum çorbası mısır unu ve sütle pişirilir.'),
           dict(label='Pirinçli Mantı',text='Pirinçli mantı Bartın düğünlerinde fırında pişirilir.'),
           dict(label='Amasra Salatası',text='Amasra salatası 26 çeşit malzemeyle yapılır.')]
    QUESTION="Bartın'da ne yenir"

    def summary(self,sentences,verdict='evet'):
        replies=[dict(cumleler=[dict(metin=t,kaynak=k) for t,k in sentences]),
                 {str(i):verdict for i in range(9)}]
        return summary.summarize(self.QUESTION,self.ITEMS,lambda *_:replies.pop(0))

    def test_only_sentences_backed_by_their_passages_stay(self):
        good='Pumpum çorbası mısır unu ve sütle pişirilir (1).'
        kept=self.summary([(good,['1','2']),
                           ('Pumpum çorbası Trabzon usulü mısır unu ve sütle pişirilir.',['1']),
                           ('Amasra salatası 40 çeşit malzemeyle yapılır.',['3']),
                           ('Pirinçli mantı düğünlerde pişirilir, mutlaka deneyin.',['2']),
                           ('Bölgenin zengin kültürel mirası ziyaretçileri büyüler.',['1'])])
        self.assertEqual(kept,[dict(text='Pumpum çorbası mısır unu ve sütle pişirilir.',sources=[0])])
        self.assertEqual(self.summary([(good,['1'])],'hayır'),[])
        self.assertEqual(self.summary([('Pumpum çorbası mısır unu ve sütle pişirilir. Mısır unu ve süt',['1'])]),kept)
        self.assertEqual(self.summary([('Pumpum çorbası mısır unu ve sütle pişi',['1'])]),[])

    def test_names_in_a_list_bring_their_own_passages(self):
        kept=self.summary([("Bartın'da Pumpum Çorbası ve Pirinçli Mantı pişirilir.",['1'])])
        self.assertEqual([s['sources'] for s in kept],[[0,1]])

    def test_questions_about_names_have_fixed_forms(self):
        never=lambda *_:self.fail('no model call is needed')
        self.assertEqual(summary.follow_ups(self.QUESTION,self.ITEMS,never),
                         ['Pumpum Çorbası nasıl yapılır?','Pirinçli Mantı neyden yapılır?','Amasra Salatası nasıl yapılır?'])
        self.assertEqual(summary.follow_ups('Baş ağrısı türleri',self.ITEMS,never)[0],'Pumpum Çorbası nedir?')

    def test_a_place_to_eat_is_not_cooked(self):
        self.assertEqual(summary.name_questions("Gaziantep'te ne yenir",[dict(label='Metanet Lokantası'),dict(label='Beyran')]),
                         ['Metanet Lokantası nerede?','Beyran neyden yapılır?'])

    def test_the_asked_event_must_be_in_the_passage(self):
        item=dict(label='15 Temmuz',text='15 Temmuz Şehitler Köprüsü Tarihî yarımada İstanbul')
        self.assertFalse(summary.supported("15 Temmuz'da İstanbul'un tarihî yarımadası fethedildi.",[item],'İstanbul ne zaman fethedildi'))
        self.assertTrue(summary.supported('İstanbul 1453 yılında fethedildi.',[dict(label='x',text='İstanbul 1453 yılında fethedildi.')],'İstanbul ne zaman fethedildi'))

    def test_a_foreign_sentence_is_not_copied(self):
        self.assertEqual(summary.quoted(dict(label='Everest',direct=True,text='Výška hory je oficiálně uznaná Nepálem a Čínou.')),'')

    def test_listed_names_become_a_sentence_and_questions(self):
        items=[dict(label='Bartın',text='Sayfada adı geçenler: Halışka, Ispıt Yemeği, Serme Ekmeği.',page=0,direct=True)]
        self.assertEqual(summary.fill(items,[]),[dict(text=items[0]['text'],sources=[0])])
        self.assertEqual(summary.follow_ups(self.QUESTION,items,lambda *_:dict(tur='yemek, içecek veya tatlı')),
                         ['Halışka nasıl yapılır?','Ispıt Yemeği neyden yapılır?','Serme Ekmeği nasıl yapılır?'])

    def test_free_questions_keep_the_topic_and_do_not_repeat(self):
        items=[dict(label='Enflasyon nedir, nasıl hesaplanır',text='Enflasyon fiyat artışıdır.',direct=True)]
        reply=dict(sorular=[dict(kaynak='1',soru=q) for q in
                            ('Enflasyon neden yükselir?','Enflasyon neden yükselir?','Enflasyon nedir?','Tarihi nedir?')])
        self.assertEqual(summary.follow_ups('Enflasyon nedir',items,lambda *_:reply),['Enflasyon neden yükselir?'])

    def test_a_summary_of_one_page_gets_a_sentence_of_another(self):
        items=[dict(i,page=0) for i in self.ITEMS]+[dict(label='Halışka',page=1,
               text='Halışka hamurunun üzerine cevizli sos dökülerek hazırlanır.')]
        told=[dict(text=i['text'],sources=[n]) for n,i in enumerate(self.ITEMS)]+[dict(text='Dört.',sources=[0])]
        self.assertEqual(summary.fill(items,told)[-1]['sources'],[3])
        self.assertEqual(len(summary.fill(items[:3],told)),4)

    def test_request_limits(self):
        good=dict(question=self.QUESTION,items=self.ITEMS)
        self.assertEqual(summary.parse(json.dumps(good)),good)
        for change in (dict(question=' '),dict(items=[]),dict(items=self.ITEMS*6),dict(extra=1),
                       dict(items=[dict(label='a',text='x'*601)]),dict(items=[dict(label='a')])):
            with self.assertRaises(ValueError):
                summary.parse(json.dumps({**good,**change}))

    def test_a_class_word_must_fit_every_name(self):
        items=[dict(label='Yoğurtlu mancar',text='Haşlanmış pancar yoğurtla sunulur.'),
               dict(label='Ballı yoğurt',text='Ballı yoğurt tatlılar arasında sayılır.'),
               dict(label='Kaha tatlısı',text='Kızartılan hamur şerbetlenir.')]
        self.assertTrue(summary.mixed('Yoğurtlu mancar ve ballı yoğurt gibi tatlılar vardır.',items[:2],'q'))
        self.assertFalse(summary.mixed('Kaha tatlısı ve ballı yoğurt gibi tatlılar vardır.',items[1:],'q'))
        self.assertFalse(summary.mixed('Yoğurtlu mancar ve kaha tatlısı sunulan yemeklerdir.',[items[0]],'q'))

    def test_short_summary_is_completed_with_source_sentences(self):
        first=dict(text='Pumpum çorbası mısır unu ve sütle pişirilir.',sources=[0])
        extra=[dict(label='Kaha',text='Kaha tatlısı kızartılıp şerbetlenen çeşitlerden…'),
               dict(label='Gıcır',text='Gıcır otunu mutlaka denemelisiniz, çok güzel.'),
               dict(label='Fotolab',text='Online baskı hizmeti veren bir sitedir.')]
        self.assertEqual(summary.fill(self.ITEMS+extra,[first]),
                         [first]+[dict(text=self.ITEMS[i]['text'],sources=[i]) for i in (1,2)])

    def test_service_route(self):
        server=ThreadingHTTPServer(('127.0.0.1',0),ap.Handler)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        port=server.server_port

        def send(method='POST',**headers):
            c=HTTPConnection('127.0.0.1',port,timeout=5)
            c.request(method,'/summary',json.dumps(dict(question='q',items=self.ITEMS)),
                      {'Content-Type':'application/json',**headers})
            r=c.getresponse()
            result=r.status,json.loads(r.read())
            c.close()
            return result

        done=dict(sentences=[],questions=[])
        with patch.object(ap,'HOST',f'127.0.0.1:{port}'),patch.object(summary,'overview',return_value=done), \
                patch.object(ap,'forget_answers') as forget:
            self.assertEqual(send(),(200,done))
            self.assertEqual(send(Origin='https://evil.example')[0],403)
            self.assertEqual(send('DELETE')[0],404)
            forget.assert_not_called()


if __name__=='__main__':
    unittest.main()

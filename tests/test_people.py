"""The only test footage is the bundled demo. Always use disposable databases."""
import http.client
import sqlite3
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock

import cv2
import numpy as np

from people import People
from server import SibylServer, ROOT


class LibraryTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=ROOT.parent)
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "test.sqlite3"
        self.book = People(self.path)
        self.a, self.b = np.eye(128, dtype=np.float32)[:2]

    def scan(self, vector, mode='match', source='s1', track='t1'):
        self.book.extractor = Mock()
        self.book.extractor.extract.return_value = vector
        return self.book.scan(b'', source, track, mode)

    def test_opt_in_and_repeat_visits(self):
        self.assertEqual(self.scan(self.a)['state'], 'unknown')
        self.assertEqual(self.scan(self.a, 'auto')['state'], 'pending')
        self.assertEqual(self.scan(self.a, 'auto', track='t2')['state'], 'pending')
        self.assertEqual(self.book.manage({'op':'list'})['people'], [])
        created = self.scan(self.a, 'auto')['person']
        self.assertEqual(created['visits'], 1)
        self.assertNotIn('feature', created)
        self.assertEqual(self.scan(self.a, 'enroll')['person']['visits'], 1)
        self.book.manage({'op':'rename', 'id':created['id'], 'name':'测试角色'})
        self.book = People(self.path)
        result = self.scan(self.a, source='s2')['person']
        self.assertEqual(result['id'], created['id'])
        self.assertEqual(result['name'], '测试角色')
        self.assertEqual(result['visits'], 2)

    def test_profile_tag_upgrade_and_validation(self):
        with sqlite3.connect(self.path) as db:
            db.execute("ALTER TABLE people DROP COLUMN tag")
            db.execute("INSERT INTO people(name,first_seen,last_seen,feature) VALUES('Demo',1,2,?)",
                       (self.a.tobytes(),))
        db.close()
        self.book = People(self.path)
        profile = self.book.manage({'op':'list'})['people'][0]
        self.assertEqual((profile['id'],profile['name'],profile['tag']),(1,'Demo',''))
        request = {'op':'rename','id':1,'name':'Demo 01'}
        self.book.manage(dict(request, tag='Studio'))
        self.assertEqual(self.book.manage(request)['people'][0]['tag'],'Studio')
        with self.assertRaises(ValueError):
            self.book.manage(dict(request, tag='x'*33))

    def test_ambiguous_or_poor_input_does_not_enroll(self):
        self.scan(self.a,'enroll')
        self.scan(self.b,'enroll')
        self.assertEqual(self.scan((self.a+self.b)/np.sqrt(2),'enroll')['state'], 'uncertain')
        self.assertEqual(self.scan(None,'enroll')['state'], 'quality')
        self.assertEqual(len(self.book.manage({'op':'list'})['people']), 2)

    def test_removal_and_no_id_reuse(self):
        original = self.scan(self.a,'enroll')['person']['id']
        self.assertEqual(self.book.manage({'op':'delete','id':original})['people'], [])
        self.assertEqual(self.scan(self.a)['state'], 'unknown')
        self.assertGreater(self.scan(self.b,'enroll')['person']['id'], original)

    def test_real_faces_across_frames(self):
        video = cv2.VideoCapture(str(ROOT/'demo.mp4'))
        self.addCleanup(video.release)
        def sample(t, x):
            video.set(cv2.CAP_PROP_POS_MSEC, t*1000)
            ok, frame = video.read()
            self.assertTrue(ok)
            roi = cv2.resize(frame[50:290, x-120:x+120], (192,192))
            return cv2.cvtColor(roi,cv2.COLOR_BGR2RGBA).tobytes()
        for x in [190,574]:
            self.assertEqual(self.book.scan(sample(0,x),'demo',str(x),'enroll')['state'],'created')
        self.book = People(self.path)
        # Reverse order and use a different part of the video.
        ids = [self.book.scan(sample(12,x),'later',str(i),'match')['person']['id']
               for i,x in enumerate([574,190])]
        self.assertEqual(ids,[2,1])

    def test_api_rejects_foreign_origin_and_invalid_size(self):
        server = SibylServer(0,self.path)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.shutdown)
        for origin, path, expected in [('https://example.org','people',403),
                                       (f'http://127.0.0.1:{server.server_port}','scan',400)]:
            client=http.client.HTTPConnection('127.0.0.1',server.server_port,timeout=3)
            self.addCleanup(client.close)
            client.request('POST','/api/'+path,b'{}',{'X-Sibyl':'local','Origin':origin})
            self.assertEqual(client.getresponse().status,expected)

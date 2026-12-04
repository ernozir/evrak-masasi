# Birleştir testindeki uyarılar için iki küçük uydurma PDF üretir (pypdf gerekir: pip install pypdf).
#  - Sifreli_Tahakkuk.pdf : açılış şifresi 1234 (birleştirilemez uyarısı)
#  - eImzali_Dekont.pdf   : imza alanı (/FT /Sig, /ByteRange) taklidi; gerçek imza YOKTUR (uyarı rozeti testi)
# Kullanım: python3 test/ek_ornekler.py
import os
from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject, DictionaryObject, ArrayObject, NumberObject, TextStringObject, ByteStringObject

kok = os.path.dirname(os.path.abspath(__file__))
ornek = os.path.join(kok, 'ornek', 'Ornek_Tekstil_2026-10')
cikti = os.path.join(kok, 'ornek-ek')

w = PdfWriter(clone_from=PdfReader(os.path.join(ornek, 'Tahakkuk_Fisi_10-2026.pdf')))
w.encrypt(user_password='1234', owner_password='evrak-masasi-test', algorithm='AES-128')
w.write(os.path.join(cikti, 'Sifreli_Tahakkuk.pdf'))

w = PdfWriter(clone_from=PdfReader(os.path.join(ornek, 'Odeme_Dekontu_25112026.pdf')))
imza = DictionaryObject({
    NameObject('/Type'): NameObject('/Sig'), NameObject('/Filter'): NameObject('/Adobe.PPKLite'),
    NameObject('/SubFilter'): NameObject('/adbe.pkcs7.detached'),
    NameObject('/ByteRange'): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(0), NumberObject(0)]),
    NameObject('/Contents'): ByteStringObject(b'\x00' * 16), NameObject('/Name'): TextStringObject('UYDURMA ORNEK'),
})
alan = DictionaryObject({
    NameObject('/FT'): NameObject('/Sig'), NameObject('/T'): TextStringObject('Imza1'),
    NameObject('/V'): w._add_object(imza), NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Widget'),
    NameObject('/Rect'): ArrayObject([NumberObject(0)] * 4), NameObject('/F'): NumberObject(132),
})
ref = w._add_object(alan)
w.pages[0][NameObject('/Annots')] = ArrayObject([ref])
w._root_object[NameObject('/AcroForm')] = DictionaryObject({NameObject('/Fields'): ArrayObject([ref]), NameObject('/SigFlags'): NumberObject(3)})
w.write(os.path.join(cikti, 'eImzali_Dekont.pdf'))
print('Sifreli_Tahakkuk.pdf ve eImzali_Dekont.pdf yazıldı')

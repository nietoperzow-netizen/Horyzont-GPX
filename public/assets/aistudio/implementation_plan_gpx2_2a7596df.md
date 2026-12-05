# Moduł rysowania tras GPX i kolekcja sylwetek tras

Rozbudowa **Horyzont GPX** o wbudowany edytor tras GPX bezpośrednio na mapie oraz dedykowaną kolekcję zapisanych tras prezentowanych jako karty z sylwetkami torów SVG. Pozwoli to rysować własne trasy dla wybranego trackera, precyzyjnie dobierać gęstość punktów GPX i zarządzać biblioteką własnych tras bez wychodzenia z aplikacji.

---

## Przegląd decyzji i potwierdzone założenia

> [!IMPORTANT]
> Poniższe kluczowe wybory zostały potwierdzone na etapie doprecyzowania wymagań i stanowią podstawę projektu:
> - **Lokalizacja kolekcji tras**: Nowa zakładka **Trasy** w lewym panelu bocznym (obok zakładek *Grupa*, *Serwer* i *Logi*).
> - **Zestaw narzędzi na dolnym pasku mapy**: **Kursor** (przesuwanie mapy i podgląd), **Ręczne**, **Wielokąt**, **Elipsa**, **Cofnij** oraz **Zapisz** (uzupełnione o zamknięcie trybu rysowania i suwak gęstości punktów).
> - **Przepływ zapisu po narysowaniu**: Szybkie okno modalne z polem nazwy (domyślnie podstawiające nazwę trackera) przed zapisaniem trasy do kolekcji i przypisaniem jej do trackera.
> - **Konwersja kształtów na punkty GPX**: Płynna regulacja gęstości próbkowania za pomocą suwaka bezpośrednio na pasku rysowania, z podglądem wynikowej liczby punktów na żywo.

Dodatkowo, załączony ciemny zrzut ekranu paska narzędzi stanowi wzorzec ergonomii i układu funkcji typu Excalidraw, natomiast wizualnie pasek zostanie dopasowany do jasnej, papierowej estetyki **Horyzont GPX** (biała półprzezroczysta powierzchnia, delikatne obramowanie, wyraźny czarny stan aktywnego narzędzia), aby spójnie współgrał z jasną mapą OpenStreetMap i panelem bocznym.

---

## 1. Koncepcja i przeznaczenie modułu

- **Co realizuje funkcja**: Użytkownik może jednym kliknięciem na karcie dowolnego trackera przejść w tryb rysowania jego trasy bezpośrednio na mapie, naszkicować kształt odręcznie, wielokątem lub elipsą, dostosować gęstość punktów GPX suwakiem i zapisać gotową trasę pod własną nazwą. Każda zapisana trasa trafia jednocześnie do trackera oraz do trwałej kolekcji w zakładce **Trasy**, gdzie wyświetla się w formie karty z wektorową sylwetką kształtu trasy (na wzór mapek torów wyścigowych).
- **Odbiorca i kontekst użycia**: Osoby testujące serwery Traccar, tworzące symulacje flot GPS, tras patrolowych, dostawczych lub testowych pętli bez konieczności używania zewnętrznych edytorów GPX.
- **Główna korzyść**: Natychmiastowe przejście od pomysłu na trasę do działającej symulacji na mapie w jednym spójnym oknie, z możliwością wielokrotnego używania, nazywania i pobierania narysowanych tras jako pliki `.gpx`.

---

## 2. Doświadczenie użytkownika (UX) i projekt wizualny

### Kluczowe ścieżki użytkownika

1. **Uruchomienie edytora z karty trackera**:
   - Na rozwiniętej karcie trackera (w sekcji zarządzania trasą lub pasku nagłówka karty) pojawia się przycisk **Rysuj trasę** (ikona pióra/ścieżki).
   - Kliknięcie aktywuje tryb rysowania dla tego konkretnego trackera: kamera delikatnie skupia się na mapie, u góry lub w rogu mapy pojawia się dyskretna etykieta wskazująca, dla którego trackera powstaje trasa (z jego kolorowym znacznikiem), a na dole mapy wysuwa się pływający pasek narzędziowy.
2. **Rysowanie i kontrola mapy**:
   - **Kursor**: Odblokowuje standardowe przesuwanie i przybliżanie mapy bez modyfikowania narysowanego szkicu (pozwala wygodnie zmienić rejon przed dalszym rysowaniem).
   - **Ręczne**: Przytrzymanie i przeciągnięcie wskaźnika rysuje płynną ścieżkę na mapie.
   - **Wielokąt**: Kolejne kliknięcia stawiają wierzchołki łamanej; podwójne kliknięcie, kliknięcie pierwszego punktu (zamknięcie pętli) lub przełączenie narzędzia domyka kształt.
   - **Elipsa**: Przeciągnięcie od punktu startowego wyznacza obwiednię okręgu lub elipsy na mapie (idealne do symulacji tras patrolowych lub okrążania obszaru).
   - **Cofnij**: W trybie wielokąta usuwa ostatnio dodany wierzchołek, a dla pozostałych kształtów cofa ostatni pociągnięty element / szkic.
3. **Dostosowanie gęstości punktów GPX na żywo**:
   - Na dolnym pasku znajduje się suwak gęstości (wyrażony w docelowym odstępie między punktami lub liczbie próbek, np. od bardzo gęstej trasy co ~5 m po rzadką co ~100 m).
   - W trakcie przesuwania suwaka podgląd na mapie natychmiast przelicza i pokazuje wynikowe punkty GPX (drobne kropki na podglądowej linii w kolorze trackera) oraz czytelny licznik (np. `84 pkt · 1.42 km`).
4. **Szybkie okno nazywania i zapis**:
   - Kliknięcie **Zapisz** otwiera zgrabny modal z polem nazwy domyślnie wypełnionym nazwą edytowanego trackera (lub wariantem np. `Nazwa Trackera` z możliwością natychmiastowej edycji).
   - Zatwierdzenie konwertuje szkic na finalną tablicę punktów GPX, zapisuje trasę w kolekcji w zakładce **Trasy**, przypisuje ją do trackera (zerując licznik postępu symulacji) i zamyka tryb rysowania.
5. **Kolekcja tras w zakładce „Trasy”**:
   - Nowa zakładka **Trasy** w pasku nawigacji panelu bocznego (layout czterech kompaktowych segmentów: *Grupa*, *Trasy*, *Serwer*, *Logi*) wyświetla siatkę/listę kart zapisanych tras GPX.
   - Każda karta przypomina kartę sylwetki toru wyścigowego: górna czysta powierzchnia eksponuje proporcjonalną wektorową sylwetkę SVG trasy z zaznaczonym punktem startu, a pod spodem znajduje się edytowalna nazwa, zwięzłe metryki (`punkty · dystans km`), szybka akcja przypisania do wybranego/aktywnego trackera, pobranie pliku `.gpx` oraz usunięcie.

### Tożsamość wizualna i motywy

- **Kierunek estetyczny**: Papierowy minimalizm narzędzia deweloperskiego (*paper-first*), wysoka precyzja geometryczna i brak wizualnego szumu.
- **Paleta kolorów i kontrast**:
  - Powierzchnie i pływający pasek rysowania: czysta biel (`--background` / `#ffffff`) na delikatnie tonalnym tle mapy i panelu (`#fafafa`), obramowania `1px solid #eaeaea`.
  - Aktywne narzędzie na pasku rysowania i główne przyciski akcji: głęboka czerń (`#171717`) z białą ikoną — bezpośrednie nawiązanie do wybranego stylu paska z inspiracji użytkownika, przełożone na jasny motyw aplikacji.
  - Akcent interakcji i aktywnego podglądu linii na mapie: wyraźny błękit (`#0070f3`) lub przypisany kolor edytowanego trackera dla linii trasy oraz subtelne punkty węzłowe.
- **Typografia i hierarchia**:
  - Nagłówki, nazwy tras i przyciski: `Plus Jakarta Sans` o zwartym prowadzeniu.
  - Metryki dystansu, odstępu w metrach, liczby punktów GPX i współrzędnych: `JetBrains Mono` z wyrównaniem kolumnowym (`tabular-nums`), aby podczas przesuwania suwaka liczby nie „skakały”.
- **Kompozycja paska i kart**:
  - Pływający dolny pasek rysowania zakotwiczony centralnie u dołu obszaru mapy (`bottom-6`), z wyśrodkowanym układem ikon narzędziowych oddzielonych subtelnymi pionowymi separatorami od sekcji suwaka gęstości i przycisków akcji (*Cofnij*, *Zapisz*, *Zamknij*).
  - Karty sylwetek w zakładce *Trasy* bez zbędnych ramek wewnątrz ramek — pojedyncza czysta karta z wyraźnym polem podglądu SVG (delikatne tło `#fafafa`, precyzyjna ścieżka SVG wycentrowana z zachowaniem proporcji geograficznych skorygowanych o szerokość geograficzną cosinusową).

### Mikrointerakcje i stany systemu

- Płynne wejście dolnego paska narzędzi i blokada przeciągania mapy w momencie wybrania narzędzia rysującego (przywracana natychmiast po kliknięciu narzędzia **Kursor** lub zamknięciu trybu).
- Czytelny kursor krzyżykowy (`crosshair`) nad mapą podczas rysowania oraz podświetlenie wierzchołka początkowego przy domykaniu wielokąta.
- Pusty stan w zakładce **Trasy** (zanim użytkownik narysuje pierwszą trasę) z czytelnym komunikatem i wskazówką jak uruchomić rysowanie z dowolnej karty trackera.
- Blokada przycisku **Zapisz**, dopóki szkic nie zawiera wystarczającej liczby punktów (np. minimum 2 punkty).

---

## 3. Kluczowe decyzje produktowe i kompromisy

- **Izolacja gestów mapy a narzędzie Kursor**:
  - *Wybrane rozwiązanie*: Gdy aktywne jest narzędzie *Ręczne*, *Wielokąt* lub *Elipsa*, przesuwanie mapy myszą i powiększanie dwuklikiem zostają tymczasowo wyłączone, aby każdy ruch rysował precyzyjny kształt; narzędzie *Kursor* przywraca swobodne przesuwanie mapy bez utraty bieżącego szkicu.
  - *Dlaczego*: Eliminuje najczęstszy błąd edytorów mapowych, gdzie próba narysowania elipsy lub krzywej przesuwa całą mapę zamiast rysować.
  - *Alternatywy*: Rysowanie z przytrzymanym klawiszem Shift — odrzucone jako mało intuicyjne i niewygodne bez klawiatury.
- **Przeliczanie geometrii przez suwak gęstości w czasie rzeczywistym**:
  - *Wybrane rozwiązanie*: Zamiast generować punkty tylko raz w chwili rysowania, edytor przechowuje surowy szkic geometryczny (wierzchołki wielokąta, parametry elipsy lub surową ścieżkę odręczną) i dynamicznie próbkuję go według wartości suwaka gęstości wyrażonej w metrach.
  - *Dlaczego*: Użytkownik widzi na mapie dokładne rozmieszczenie wynikowych punktów GPX i dystans przed zapisaniem, a zmiana gęstości nie wymaga ponownego rysowania kształtu.
  - *Alternatywy*: Stała liczba punktów lub brak podglądu punktów pośrednich — odrzucone na rzecz pełnej kontroli nad płynnością ruchu trackera.
- **Trwałość kolekcji tras i integracja z istniejącą konfiguracją**:
  - *Wybrane rozwiązanie*: Zapisywanie kolekcji narysowanych tras w pamięci lokalnej przeglądarki (`localStorage`) oraz dołączenie ich do eksportu/importu pliku ustawień `.json` wraz z możliwością pobrania dowolnej trasy jako standardowy plik `.gpx`.
  - *Dlaczego*: Zachowuje prostotę i brak zależności od zewnętrznego backendu, gwarantując jednocześnie, że stworzone trasy nie zginą po odświeżeniu strony i mogą zostać użyte w zewnętrznych narzędziach.
- **Korekta proporcji sylwetek SVG dla szerokości geograficznych**:
  - *Wybrane rozwiązanie*: Podczas rzutowania współrzędnych `(lat, lon)` na miniatury SVG w kartach tras zastosowana zostanie korekta skali poziomej przez `cos(średnia szerokość geograficzna)`.
  - *Dlaczego*: Na szerokościach geograficznych Polski (ok. 50–54°N) surowe współrzędne bez korekty cosinusowej spłaszczają okręgi w pionie; korekta sprawia, że narysowane koło czy tor wygląda na karcie dokładnie tak samo proporcjonalnie jak na mapie.

---

## 4. Architektura techniczna i model danych

### Diagram architektury i przepływu danych

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         STAN APLIKACJI (Pamięć + localStorage)            │
│  ┌────────────────────┐   ┌─────────────────────┐   ┌──────────────────┐  │
│  │ Lista Trackerów    │   │ Kolekcja Zapisanych │   │ Stan Edytora GPX │  │
│  │ (przypisana trasa) │   │ Tras (SavedRoute[]) │   │ (narzędzie, szkic│  │
│  └─────────┬──────────┘   └──────────┬──────────┘   │  gęstość, cel)   │  │
│            │                         │              └────────┬─────────┘  │
└────────────┼─────────────────────────┼───────────────────────┼────────────┘
             │                         │                       │
             ▼                         ▼                       ▼
┌────────────────────────┐ ┌───────────────────────┐ ┌──────────────────────┐
│ Panel Boczny: Zakładka │ │ Panel Boczny: Nowa    │ │ Obszar Mapy (Leaflet)│
│ "Grupa" (Karty Tracker)│ │ Zakładka "Trasy"      │ │                      │
│                        │ │                       │ │ • Warstwy trackerów  │
│ • Przycisk [Rysuj] ────┼─┼─ aktywuje edytor      │ │ • Warstwa szkicu i   │
│ • Wybór przypisanej    │ │ • Karty z SVG sylwetką│ │   punktów podglądu   │
│   trasy z kolekcji     │ │ • Zmiana nazwy inline │ │ • Dolny Pasek Narzędzi│
└────────────────────────┘ │ • Przypisz / Pobierz  │ │   (Kursor, Ręczne,   │
                           │   GPX / Usuń          │ │    Wielokąt, Elipsa, │
                           └───────────▲───────────┘ │    Suwak, Cofnij,    │
                                       │             │    Zapisz, Zamknij)  │
                                       │             └──────────┬───────────┘
                                       │                        │
                                       │   ┌────────────────────▼───────────┐
                                       └───┤ Modal Szybkiego Nazywania Trasy│
                                           │ (domyślnie nazwa trackera)     │
                                           └────────────────────────────────┘
```

### Model danych i stan

- **Zapisana trasa (`SavedRoute`)**: Identyfikator unikalny, nazwa nadana przez użytkownika, tablica wygenerowanych punktów GPX (`Waypoint[]`), typ źródłowego kształtu (ręczne / wielokąt / elipsa), obliczony dystans całkowity w kilometrach oraz znacznik czasu utworzenia.
- **Stan edytora rysowania**: Identyfikator edytowanego trackera (lub `null`, gdy tryb nieaktywny), aktywne narzędzie (`cursor`, `freehand`, `polygon`, `ellipse`), wartość gęstości próbkowania w metrach, surowa geometria bieżącego szkicu (w tym historia kroków do obsługi cofania) oraz wyliczone na bieżąco punkty podglądu GPX.
- **Powiązanie z trackerem**: Każdy tracker zachowuje odniesienie do wybranej trasy z kolekcji (obok istniejących tras predefiniowanych i plików zewnętrznych), dzięki czemu po wyborze lub narysowaniu nowej trasy interfejs czytelnie pokazuje jej nazwę na karcie trackera.

### Mapowanie interakcji na logikę komponentów

- **Przeliczanie geometrii (Serwis GPX / Geometria)**:
  - Funkcja próbkowania odcinków (*poliline resampling*): dzieli łamaną na równomierne punkty oddalone o zadaną odległość Haversine z suwaka gęstości, zachowując ostre narożniki wielokąta lub gładko rozkładając punkty na krzywej odręcznej.
  - Funkcja generowania elipsy: na podstawie środka i promieni kątowych wylicza zamkniętą pętlę punktów GPX o liczbie próbek dostosowanej do obwodu i wartości suwaka.
  - Serializator GPX i generator miniatury SVG: eksportuje punkty do poprawnego dokumentu XML `.gpx` (`<trk><trkseg><trkpt>...`) oraz normalizuje współrzędne do znormalizowanego `viewBox` SVG z korektą cosinusową.
- **Kontroler mapy i paska dolnego**:
  - Subskrybuje zdarzenia wskaźnika na kontenerze mapy wyłącznie wtedy, gdy aktywne narzędzie rysowania nie jest kursorem.
  - Renderuje na dedykowanej warstwie Leaflet podgląd surowego kształtu, linię wynikową GPX oraz dyskretne markery wygenerowanych punktów GPX bez kolidowania z markerami działającej symulacji.
  - Zapisanie otwiera modal nazwy; zatwierdzenie dodaje rekord do kolekcji tras, aktualizuje `route` docelowego trackera i resetuje jego indeks startowy, zachowując pełną ciągłość pozostałych uruchomionych trackerów.
- **Zakładka kolekcji tras i lokalizacja językowa**:
  - Pełna obsługa słowników językowych PL/EN dla narzędzi paska, podpowiedzi, modalu zapisu, pustego stanu oraz przycisków w kartach sylwetek.

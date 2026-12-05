# Traccar GPS Simulator - Dziennik Projektu (Dev Branch)

**Baza:** v0.4.5 (Legacy Stable)
**Obecna Wersja:** v0.6.5 (Current Stable)
**Data:** 2025-05-21

---

## 🧠 AI Insights & Suggestions (Propozycje Rozwoju)

Jako Twój "Senior Engineer", widzę kilka kierunków, które mogą przenieść tę aplikację na wyższy poziom, zachowując jej lekkość (Client-Side only).

### 1. Interaktywny Kreator Tras (Priorytet UX)
Obecnie mamy presety lub upload pliku. Brakuje "szybkiej akcji".
*   **Pomysł:** Tryb "Rysowania". Klikasz na mapie → stawia pinezkę. Algorytm łączy punkty linią prostą (lub używa prostego routingu OSRM, jeśli dodamy zapytania sieciowe).
*   **Wdrożenie:**
    *   Dodanie trybu edycji w `SimulationMap.tsx`.
    *   Tablica `customWaypoints` w stanie aplikacji.
    *   Możliwość przeciągania markerów (Leaflet Draggable Markers).

### 2. Symulacja Zachowania Kierowcy (Realizm)
Obecnie punkt przesuwa się ze stałą prędkością (z uwzględnieniem mnożnika). To mało realistyczne dla systemów wykrywania zdarzeń (np. gwałtowne hamowanie).
*   **Pomysł:** Dodanie "Szumu" (Jitter) do GPS i zmiennej prędkości.
*   **Wdrożenie:**
    *   Losowe odchylenia współrzędnych o +/- 2-5 metrów (symulacja niedokładności GPS).
    *   Zwalnianie na "zakrętach" (analiza kąta `bearing` między punktami – jeśli ostry kąt, zmniejszamy speed).
    *   Generowanie zdarzeń (events) typu "Alarm", "Sos" przyciskami w UI.

### 3. Obsługa Wielu Protokołów (Elastyczność)
Obecnie hardcodujemy OsmAnd (`?id=...&lat=...`).
*   **Pomysł:** Dropdown z wyborem protokołu w konfiguracji.
*   **Wdrożenie:**
    *   **OsmAnd:** (Obecny) HTTP GET/POST.
    *   **T55 / GT06:** (Trudne w przeglądarce, wymaga TCP - pomijamy).
    *   **Wiatrack / Meiligao:** Często proste formaty tekstowe HTTP.
    *   Dla przeglądarki najbezpieczniej zostać przy wariacjach HTTP, ale pozwolić użytkownikowi definiować nazwy parametrów (np. `device_id` zamiast `id`).

### 4. PWA & Offline First
Skoro to narzędzie client-side, powinno działać w terenie (np. na tablecie w samochodzie testowym) bez internetu (po załadowaniu).
*   **Pomysł:** Zrobienie z tego instalowalnej aplikacji PWA.
*   **Wdrożenie:** Dodanie `manifest.json` i prostego Service Workera cache'ującego zasoby (Leaflet CSS, skrypty).

---

## 🚀 Roadmapa (Fork Focus)

### Priorytet 1: User Onboarding (Zrealizowane w v0.6.x)
- [x] **Welcome Modal:** Ekran startowy (blokujący) z powitaniem.
- [x] **Spotlight Tour (Samouczek):** Interaktywne podświetlanie elementów UI.
- [x] **Footer & Credits:** Informacje o wersji i autorze.

### Priorytet 2: Manual Route Editor (Cel: v0.7.0)
Zamiast wgrywać pliki, użytkownik klika po mapie, tworząc trasę.
- [ ] Tryb edycji (przełącznik w UI).
- [ ] Dodawanie punktów kliknięciem (Marker placement).
- [ ] Zapisywanie wyklikanej trasy do pamięci jako "Custom Route".

### Priorytet 3: Symulacja Floty (Cel: v0.8.0)
- [ ] Możliwość zdefiniowania wielu urządzeń (Device A, Device B).
- [ ] Przypisanie różnych tras do różnych urządzeń.
- [ ] Równoległe wysyłanie requestów.

---

## 📜 Pełna Historia Zmian

### v0.6.x - UI/UX Refinement & Onboarding (Stable)
**v0.6.5 (2025-05-21)**
*   **Content:** Zmiana podtytułu na "Symulator Traccar (OsmAnd)" dla precyzji.
*   **UI:** Dodanie stopki (Footer) w oknie powitalnym zawierającej:
    - Autora i link do GitHub.
    - Numer wersji i datę ostatniej aktualizacji.
*   **Status:** Wersja oznaczona jako **Stable**.

**v0.6.4 (2025-05-21)**
*   **Style:** Zmniejszenie rozmycia tła (blur) w modalu powitalnym dla "lżejszego" efektu.
*   **Layout:** Wyśrodkowanie listy funkcji w modalu (ikona nad tekstem).
*   **Spacing:** Zmniejszenie odstępów, aby przycisk startu był lepiej widoczny na mniejszych ekranach.

**v0.6.3 (2025-05-21)**
*   **Redesign:** Całkowita przebudowa okna powitalnego. Zmiana z szerokiego układu poziomego na smukły, pionowy (mobile-friendly).
*   **UX:** Przycisk Samouczka przeniesiony pod przycisk Start (jako link tekstowy).
*   **Icon:** Zmiana ikony samouczka na "Czapkę Absolwenta" (GraduationCap).

**v0.6.1 - v0.6.2 (2025-05-21)**
*   **Feature (Tutorial):** Wdrożenie silnika "Spotlight Tour".
    - Krok po kroku podświetla kluczowe elementy interfejsu (Serwer, Mapa, Logi).
    - Obsługa przerywania i wznawiania samouczka.
    - Dynamiczne pozycjonowanie dymków z opisami.

### v0.5.x - Dev Branch Start
**v0.5.0 (2025-05-21)**
*   **Onboarding:** Dodano ekran powitalny (Welcome Modal) z możliwością permanentnego ukrycia (LocalStorage).
    - Wersja finalna modala: pełnoekranowy overlay (backdrop-blur) bez ramek.
    - Dodano placeholder na logo.
*   **Project:** Rozpoczęto nową gałąź rozwojową (Fork).

### v0.4.x - UX & Polish (Legacy)
**v0.4.5 (2025-05-20)**
*   **UX:** Licznik punktów (PTS) jest teraz widoczny stale w sekcji trasy.
*   **Release:** Oznaczono jako stabilną wersję do publicznych testów.

**v0.4.4 (2025-05-20)**
*   **UX Refactor:** Przeniesiono licznik punktów (PTS) z głównego nagłówka do sekcji "Źródło Trasy".

**v0.4.2 (2025-05-20)**
*   **Feature (HUD):** Dodano "Heads-Up Display" dla logów bezpośrednio na mapie (efekt Matrix).

**v0.4.0 (2025-05-20)**
*   **Feature (Deep Linking):** Aplikacja odczytuje parametry URL przy starcie (`?server=...`, `?id=...`).
*   **Feature (Share):** Dodano modal "Udostępnij".

### v0.3.x - Content & Branding
**v0.3.0 (2025-05-20)**
*   **Rebranding:** Zmiana nazwy na "Hyper GPX SIM".
*   **Style:** Zmiana palety kolorów na ciemniejszą (Slate-950).

### v0.2.x - Core Functionality
**v0.2.3 (2025-05-20)**
*   **i18n:** Wdrożenie obsługi wielu języków (PL/EN).

**v0.2.1 (2025-05-20)**
*   **Feature (Diagnostic):** Dodano tryb "Burst Mode" (szybki test połączenia).

### v0.1.x - Prototype
**v0.1.0 (2025-05-19)**
*   **Init:** Pierwsza wersja działająca (Leaflet + GPX Parser + Traccar API fetch).
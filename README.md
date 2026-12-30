# Sunny side of Womo

Dashboard-Karte für Home Assistant, die zeigt, **wann die Sonne auf die Türseite Deines Wohnmobils scheint**. Das Wohnmobil steht in der Mitte einer OpenStreetMap-Karte mit Entfernungsringen, die Front ist immer oben.

*Home Assistant dashboard card that shows when the sun reaches the door side of your motorhome, on an OpenStreetMap radar with the front facing up. The card and its editor switch to English automatically.*

![Heute](images/heute.png)

| Morgen | Handy, dunkel |
|---|---|
| ![Morgen](images/morgen.png) | ![Handy](images/handy.png) |

*Die Bilder zeigen Beispieldaten mit gezeichnetem Kartenhintergrund. In Home Assistant erscheint dort OpenStreetMap.*

## Installation über HACS

1. HACS öffnen, oben rechts im Menü **Benutzerdefinierte Repositories** wählen.
2. `https://github.com/BreitiDE/ha-womo-sun-card` eintragen, Typ **Dashboard**.
3. **Sunny side of Womo** herunterladen und den Browser neu laden.

**Ohne HACS:** `dist/ha-womo-sun-card.js` nach `/config/www/` kopieren und unter *Einstellungen → Dashboards → Ressourcen* als JavaScript-Modul mit der URL `/local/ha-womo-sun-card.js` eintragen.

## Einrichten

Dashboard bearbeiten, **Karte hinzufügen**, nach „Sunny side of Womo“ suchen. Passende Sensoren schlägt die Karte anhand der Entitäts-ID vor, im Editor kannst Du alle ändern.

![Editor](images/editor.png)

## Radar und Daten als zwei Karten

Füge die Karte zweimal hinzu und wähle im Editor unter **Ansicht** einmal „Nur Radar“ und einmal „Nur Daten“. Nutzen beide dieselben Sensoren und liegen auf derselben Seite, wirken „Heute/Morgen“ und die Zeitleiste auf beide. Den Umschalter „Heute/Morgen“ kannst Du deshalb in einer der Karten ausblenden.

Für gleich hohe Karten trägst Du in beiden dieselbe **Höhe** ein, empfohlen sind 450 bis 550 px. Radar und Zeitleiste passen sich an. Reicht die Höhe nicht, lässt sich der Inhalt scrollen.

Mit **Kompakt** wird die Radar-Karte quadratisch und der Kreis größer. Umschalter, Titel und Uhrzeit sitzen dann in den Ecken. Das passt gut neben andere quadratische Karten. Das Feld **Höhe** bleibt dafür leer.

![Kompakt](images/kompakt.png)

![Zwei Karten](images/zwei-karten.png)

## Ablesen

- **Sonnenbahn:** Am Rand steht die Sonne am Horizont, in der Mitte senkrecht über Dir. Orange heißt Sonne auf der Türseite, Grau heißt Schatten.
- **Zeitleiste:** Ziehen oder Pfeiltasten verschieben die Uhrzeit, die Sonne auf dem Radar wandert mit. Die Balken darunter zeigen die Bewölkung je Stunde.
- **Morgen:** rechnet mit der aktuellen Position und Ausrichtung.

## Kompass ungenau? Manuell einstellen

Mit **Kompass | Manuell** oben links im Radar übersteuerst Du den Heading-Sensor:

1. Tippe auf **Manuell**. Norden ist oben, das Fahrzeug zeigt nach Norden (0°).
2. Ziehe das orange **N** am Kreisrand, bis Straßen und Gebäude so liegen wie in Wirklichkeit. Fein einstellen kannst Du mit **−** und **+**, oder Du tippst die Gradzahl ein.
3. Mit **Kompass** gilt wieder der Sensor.

Der Wert wird nicht gespeichert. Beim nächsten Aufruf der Seite gilt immer der Kompass.

![Manuell](images/manuell.png)

## YAML

```yaml
type: custom:ha-womo-sun-card
latitude: sensor.womo_gps_latitude
longitude: sensor.womo_gps_longitude
heading: sensor.womo_gps_heading
elevation: sensor.sun_solar_elevation
azimuth: sensor.sun_solar_azimuth
motor: binary_sensor.womo_motor
weather: weather.womo
radius: 100
```

| Option | Standard | Bedeutung |
|---|---|---|
| `latitude` | – | **Pflicht:** Sensor mit dem Breitengrad |
| `longitude` | – | **Pflicht:** Sensor mit dem Längengrad |
| `heading` | – | **Pflicht:** Sensor mit der Kompassrichtung der Front in Grad, 0 = Norden |
| `view` | `all` | Ansicht: `all` (Radar und Daten), `radar` oder `data` |
| `title` | `Sunny side of Womo` | Überschrift |
| `show_title` | `true` | Überschrift anzeigen |
| `show_time` | `true` | Zeile „Jetzt, 15:07“ anzeigen. Eine an der Zeitleiste gewählte Zeit erscheint immer |
| `show_day` | `true` | Umschalter „Heute/Morgen“ anzeigen |
| `show_mode` | `true` | Umschalter „Kompass/Manuell“ im Radar anzeigen. In der kompakten Ansicht ersetzt er den Titel |
| `compact` | `false` | Quadratische Karte mit größerem Kreis, nur für `view: radar` |
| `height` | automatisch | Höhe der Karte in Pixeln, 200 bis 2000 |
| `radius` | `100` | Radius der Karte in Metern, 20 bis 5000 |
| `door_side` | `right` | Türseite: `right` oder `left` |
| `sun_source` | `gps` | aktueller Sonnenstand: `gps` (aus der Position berechnet) oder `sensor` (aus `elevation` und `azimuth`) |
| `elevation` | – | Sensor mit der Sonnenhöhe, nur für `sun_source: sensor` |
| `azimuth` | – | Sensor mit der Sonnenrichtung, nur für `sun_source: sensor` |
| `motor` | – | `binary_sensor` für den Motorstatus |
| `motor_off_state` | `auto` | Zustand, bei dem der Motor aus ist: `on`, `off` oder `auto`. Automatisch gelten Öffnungssensoren bei „geöffnet“ als aus, alle anderen bei „aus“ |
| `weather` | – | Wetter-Entität. Für die Bewölkung muss sie eine stündliche Vorhersage liefern |
| `tile_url` | OpenStreetMap | eigener Kartenserver, z. B. `https://example.org/{z}/{x}/{y}.png` |

## Gut zu wissen

- Die Karte kennt nur den Sonnenstand. Schatten durch Bäume, Gebäude oder Berge berücksichtigt sie nicht.
- Die Sonnensensoren von Home Assistant rechnen mit dem dort eingestellten Heimatstandort. Unterwegs ist `sun_source: gps` deshalb genauer.
- Der Heading-Sensor muss auch im Stand stimmen. Das leistet ein Kompass. Ein reiner GPS-Kurs gilt nur während der Fahrt.
- Das Wohnmobil ist zur besseren Lesbarkeit vergrößert dargestellt.
- Die Kartenbilder lädt Dein Browser direkt von OpenStreetMap. Dabei erfährt der Server den angezeigten Kartenausschnitt. Ohne Internet bleiben Radar und Sonnenbahn sichtbar.

Getestet mit Home Assistant 2026.12.4.

## Unterstützen

Wenn Dir die Karte gefällt: [Spenden über PayPal](https://paypal.me/breitide)

## Lizenz

[MIT](LICENSE). Kartendaten © [OpenStreetMap-Mitwirkende](https://www.openstreetmap.org/copyright)

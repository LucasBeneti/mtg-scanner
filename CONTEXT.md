# MTG Scanner

Context for the app that identifies Magic: The Gathering card printings from the camera and shows their prices.

## Language

**Card**:
The abstract Magic object (name, oracle text, type), independent of set and finish.
_Avoid_: generic card

**Printing**:
A specific edition of a Card, identified by Set + Collector number. It is what has its own price and image.
_Avoid_: version, variant

**Set**:
The editorial collection a Printing belongs to (e.g., FDN, BLB).
_Avoid_: edition, collection

**Collector number**:
The identifier of a Printing within the Set (e.g., 125, 125a, 125★).
_Avoid_: card number, code

**Card face**:
One of the faces of a two-faced Card; name, oracle text and image may vary per face.
_Avoid_: side, back

**Finish**:
The physical finish of a Printing: normal, foil or etched.
_Avoid_: type, variant

**Scan**:
A photo taken by the user from which the app tries to extract the Set and Collector number.
_Avoid_: capture, reading

**Scan attempt**:
A crop of the same photo, processed by OCR and the parser. A Scan has up to five Scan attempts (the OCR ladder).
_Avoid_: attempt, rung, pass

**Confirmation**:
The rule that accepts a Scan result. A strict anchor (`SET • LANGUAGE` complete) is accepted immediately; a loose reading (set code and number on the same line, or set code on the line below) only becomes a Confirmation when two Scan attempts agree on the same code. Without agreement there is no Scryfall query.
_Avoid_: match, detection, vote

**Collector window**:
The region of the Printing, printed in the bottom-left corner, where the Set, the Collector number and the language code sit. It is the same region drawn as the yellow guide and the basis of every OCR crop.
_Avoid_: yellow box, crop, sub-box

**User focus lock**:
The focus lock set by the user when tapping the preview: camera focus moves to the tapped point and stays locked there (AF only; exposure and white balance remain automatic) until the next tap. Triggering a Scan never changes focus; without a lock, the camera uses the default continuous AF.
_Avoid_: app autofocus, auto focus

**Focus ring**:
Temporary visual indicator that appears at the tapped point of the preview when setting a User focus lock.
_Avoid_: focus circle, focus mark

**List**:
A named grouping of cards the user owns. Lists are independent and may overlap.
_Avoid_: collection, inventory

**List item**:
A Printing + Finish within a List, with a quantity.
_Avoid_: card, copy

**Entry price**:
The market quote of a Finish at the moment the List item was last added to the List. It stays frozen until a new addition.
_Avoid_: scan price, purchase price

**Current price**:
The most recent quote obtained for the Finish of a List item.
_Avoid_: today's price, sale price

**Price override**:
A unit price manually set by the user for a List item, with an optional note and last-edited date. It takes precedence over Current price and Entry price in the Estimated value, but does not replace Current price in the database.
_Avoid_: manual price, corrected price, paid price

**Estimated value**:
The value of a List calculated as `quantity × (Price override ?? Current price ?? Entry price)`.
_Avoid_: collection value

**Last accessed**:
The last opening or modification of a List; it is the sort criterion on the Home screen.
_Avoid_: last edit

**Copy**:
An individual physical instance of a card. Not modeled in the MVP; `quantity` is just a count on the List item.
_Avoid_: unit

**FX rate**:
The USD-to-BRL exchange quote used for BRL prices, with the source that provided it, its market date, and when it was last fetched.
_Avoid_: exchange rate, conversion rate

**Display currency**:
The currency chosen by the user for showing prices, either USD or BRL. Stored prices remain in USD cents.
_Avoid_: active currency, price currency

**Stale rate**:
A cached FX rate older than the 24-hour freshness window, shown with a stale indicator. It is distinct from a failed refresh, where the latest attempt to load a quote failed.
_Avoid_: expired quote, old rate

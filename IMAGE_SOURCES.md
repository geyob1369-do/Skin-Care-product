# Image sources

Product and category images now come from the product records returned by the
backend API (`imageUrl`). The Home screen no longer uses a local mock catalog.

The Home promotion banner uses one public Pexels image as temporary campaign
artwork (`HomePromoImageUrl` in
`app/src/main/java/com/localskincare/presentation/home/components/HomePromoBanner.kt`).

Pexels says its photos are free to use, attribution is not required, and images
may be used in apps and e-commerce shops. Its license also prohibits implying
endorsement by people or brands depicted: <https://www.pexels.com/license/>.

| Use | Photographer | Pexels photo page |
| --- | --- | --- |
| Promotion banner | Elena Druzhinina | https://www.pexels.com/photo/bottle-of-serum-7817511/ |

Replace this banner URL with owned campaign artwork when it is available.

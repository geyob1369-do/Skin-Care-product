// Catalog data copied from the Android mock source:
// app/src/main/java/com/localskincare/data/mock/HomeMockCatalog.kt
//
// Source facts:
// - 6 categories. The Android category model has no description or image URL.
// - 10 products. Each product has one image URL in the mock data.
// - prices are in ETB (priceEtb).
// - stock comes from availableQuantity.
// - rating comes from rating.
// - description comes from longDescription (the full product description).
// - the Android mock has no explicit "is available" flag, so is_available
//   stays at the database default (TRUE).

export const categories = [
  { name: 'Facial Care' },
  { name: 'Body Care' },
  { name: 'Hair Care' },
  { name: 'Sunscreen' },
  { name: 'Moisturizers' },
  { name: 'Serums' },
];

export const products = [
  {
    slug: 'gentle-oat-cleanser',
    name: 'Gentle Oat Cleanser',
    description:
      'A gentle, low-foam daily cleanser that lifts away sunscreen and everyday impurities without leaving skin feeling tight. Oat extract brings a soft, comforting finish.',
    categoryName: 'Facial Care',
    price: 1250,
    rating: 4.9,
    stockQuantity: 18,
    imageUrl:
      'https://images.pexels.com/photos/15369086/pexels-photo-15369086.jpeg?cs=srgb&dl=pexels-mich-graphics-420890924-15369086.jpg&fm=jpg',
  },
  {
    slug: 'daily-veil-moisturizer',
    name: 'Daily Veil Moisturizer',
    description:
      'A lightweight moisturizer made for daily use. It layers comfortably under sunscreen and leaves skin feeling soft, calm, and hydrated through the day.',
    categoryName: 'Moisturizers',
    price: 1680,
    rating: 4.8,
    stockQuantity: 14,
    imageUrl:
      'https://images.pexels.com/photos/6738804/pexels-photo-6738804.jpeg?cs=srgb&dl=pexels-dagmara-dombrovska-22732579-6738804.jpg&fm=jpg',
  },
  {
    slug: 'dew-drop-serum',
    name: 'Dew Drop Serum',
    description:
      'A silky serum for a simple morning or evening ritual. Press a few drops into clean skin before moisturizer for a smooth, dewy finish.',
    categoryName: 'Serums',
    price: 1950,
    rating: 4.9,
    stockQuantity: 9,
    imageUrl:
      'https://images.pexels.com/photos/34939693/pexels-photo-34939693.jpeg?cs=srgb&dl=pexels-prolificpeople-34939693.jpg&fm=jpg',
  },
  {
    slug: 'daily-mineral-sunscreen',
    name: 'Daily Mineral SPF 50',
    description:
      'A daily SPF 50 sunscreen for face and neck. Apply generously as the final morning skincare step and reapply during extended time outdoors.',
    categoryName: 'Sunscreen',
    price: 2250,
    rating: 4.7,
    stockQuantity: 21,
    imageUrl:
      'https://images.pexels.com/photos/16378479/pexels-photo-16378479.jpeg?cs=srgb&dl=pexels-mearlywan-307951439-16378479.jpg&fm=jpg',
  },
  {
    slug: 'nourishing-body-oil',
    name: 'Nourishing Body Oil',
    description:
      'A nourishing body oil for post-shower care. Massage a small amount into damp skin for a soft, comfortable glow.',
    categoryName: 'Body Care',
    price: 1780,
    rating: 4.8,
    stockQuantity: 11,
    imageUrl:
      'https://images.pexels.com/photos/20053658/pexels-photo-20053658.jpeg?cs=srgb&dl=pexels-anna-androshuk-503021094-20053658.jpg&fm=jpg',
  },
  {
    slug: 'botanical-hair-mask',
    name: 'Botanical Hair Mask',
    description:
      'A weekly hair mask that adds a moment of care to wash day. Smooth through the lengths, leave for several minutes, then rinse thoroughly.',
    categoryName: 'Hair Care',
    price: 1540,
    rating: 4.6,
    stockQuantity: 7,
    imageUrl:
      'https://images.pexels.com/photos/7428102/pexels-photo-7428102.jpeg?cs=srgb&dl=pexels-cottonbro-7428102.jpg&fm=jpg',
  },
  {
    slug: 'hibiscus-balance-toner',
    name: 'Hibiscus Balance Toner',
    description:
      'A refreshing toner for the step between cleansing and moisturizing. Its light, water-like texture leaves skin feeling comfortable and ready for the rest of your routine.',
    categoryName: 'Facial Care',
    price: 980,
    rating: 4.7,
    stockQuantity: 16,
    imageUrl:
      'https://images.pexels.com/photos/8709603/pexels-photo-8709603.jpeg?cs=srgb&dl=pexels-liana-horodetska-5077625-8709603.jpg&fm=jpg',
  },
  {
    slug: 'barrier-comfort-cream',
    name: 'Barrier Comfort Cream',
    description:
      'A rich, cushiony cream for skin that needs extra comfort. Use as the final step in an evening routine or wherever skin feels dry.',
    categoryName: 'Moisturizers',
    price: 1820,
    rating: 4.8,
    stockQuantity: 8,
    imageUrl:
      'https://images.pexels.com/photos/13794471/pexels-photo-13794471.jpeg?cs=srgb&dl=pexels-bphet-13794471.jpg&fm=jpg',
  },
  {
    slug: 'hyaluronic-dew-serum',
    name: 'Hyaluronic Dew Serum',
    description:
      'A lightweight hydrating serum for morning or evening. Apply to slightly damp skin, then follow with moisturizer to help hold in a comfortable, fresh feel.',
    categoryName: 'Serums',
    price: 2180,
    rating: 4.9,
    stockQuantity: 10,
    imageUrl:
      'https://images.pexels.com/photos/14920146/pexels-photo-14920146.jpeg?cs=srgb&dl=pexels-luchik-14920146.jpg&fm=jpg',
  },
  {
    slug: 'citrus-glow-essence',
    name: 'Citrus Glow Essence',
    description:
      'A silky essence that fits easily into a simple routine. Smooth a few drops over clean skin before applying moisturizer.',
    categoryName: 'Serums',
    price: 1980,
    rating: 4.6,
    stockQuantity: 13,
    imageUrl:
      'https://images.pexels.com/photos/7817511/pexels-photo-7817511.png?cs=srgb&dl=pexels-elena-druzhinina-54874780-7817511.jpg&fm=jpg',
  },
];

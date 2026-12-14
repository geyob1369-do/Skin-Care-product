package com.localskincare.data.mock

import com.localskincare.models.Product
import com.localskincare.models.ProductImageTone
import com.localskincare.models.SkincareCategory

const val homePromoImageUrl =
    "https://images.pexels.com/photos/7817511/pexels-photo-7817511.png?cs=srgb&dl=pexels-elena-druzhinina-54874780-7817511.jpg&fm=jpg"

val skincareCategories = listOf(
    SkincareCategory(id = "facial-care", name = "Facial Care", mark = "FC"),
    SkincareCategory(id = "body-care", name = "Body Care", mark = "BC"),
    SkincareCategory(id = "hair-care", name = "Hair Care", mark = "HC"),
    SkincareCategory(id = "sunscreen", name = "Sunscreen", mark = "SPF"),
    SkincareCategory(id = "moisturizers", name = "Moisturizers", mark = "MO"),
    SkincareCategory(id = "serums", name = "Serums", mark = "SE"),
)

val mockProductCatalog = listOf(
    Product(
        id = "gentle-oat-cleanser",
        name = "Gentle Oat Cleanser",
        description = "A soft start to your day",
        category = "Facial Care",
        priceEtb = 1250,
        rating = 4.9f,
        reviewCount = 38,
        imageUrl = "https://images.pexels.com/photos/15369086/pexels-photo-15369086.jpeg?cs=srgb&dl=pexels-mich-graphics-420890924-15369086.jpg&fm=jpg",
        imageTone = ProductImageTone.Sage,
        badge = "BESTSELLER",
        isBestSeller = true,
        availableQuantity = 18,
        longDescription = "A gentle, low-foam daily cleanser that lifts away sunscreen and everyday impurities without leaving skin feeling tight. Oat extract brings a soft, comforting finish.",
    ),
    Product(
        id = "daily-veil-moisturizer",
        name = "Daily Veil Moisturizer",
        description = "Light, comforting hydration",
        category = "Moisturizers",
        priceEtb = 1680,
        rating = 4.8f,
        reviewCount = 26,
        imageUrl = "https://images.pexels.com/photos/6738804/pexels-photo-6738804.jpeg?cs=srgb&dl=pexels-dagmara-dombrovska-22732579-6738804.jpg&fm=jpg",
        imageTone = ProductImageTone.Cream,
        badge = "DAILY CARE",
        isBestSeller = true,
        availableQuantity = 14,
        longDescription = "A lightweight moisturizer made for daily use. It layers comfortably under sunscreen and leaves skin feeling soft, calm, and hydrated through the day.",
    ),
    Product(
        id = "dew-drop-serum",
        name = "Dew Drop Serum",
        description = "A silky layer for your ritual",
        category = "Serums",
        priceEtb = 1950,
        rating = 4.9f,
        reviewCount = 21,
        imageUrl = "https://images.pexels.com/photos/34939693/pexels-photo-34939693.jpeg?cs=srgb&dl=pexels-prolificpeople-34939693.jpg&fm=jpg",
        imageTone = ProductImageTone.Sand,
        isBestSeller = true,
        availableQuantity = 9,
        longDescription = "A silky serum for a simple morning or evening ritual. Press a few drops into clean skin before moisturizer for a smooth, dewy finish.",
    ),
    Product(
        id = "daily-mineral-sunscreen",
        name = "Daily Mineral SPF 50",
        description = "A light finish for sunny days",
        category = "Sunscreen",
        priceEtb = 2250,
        rating = 4.7f,
        reviewCount = 19,
        imageUrl = "https://images.pexels.com/photos/16378479/pexels-photo-16378479.jpeg?cs=srgb&dl=pexels-mearlywan-307951439-16378479.jpg&fm=jpg",
        imageTone = ProductImageTone.Clay,
        badge = "SPF 50",
        availableQuantity = 21,
        longDescription = "A daily SPF 50 sunscreen for face and neck. Apply generously as the final morning skincare step and reapply during extended time outdoors.",
    ),
    Product(
        id = "nourishing-body-oil",
        name = "Nourishing Body Oil",
        description = "A soft glow from shoulder to toe",
        category = "Body Care",
        priceEtb = 1780,
        rating = 4.8f,
        reviewCount = 17,
        imageUrl = "https://images.pexels.com/photos/20053658/pexels-photo-20053658.jpeg?cs=srgb&dl=pexels-anna-androshuk-503021094-20053658.jpg&fm=jpg",
        imageTone = ProductImageTone.Sand,
        availableQuantity = 11,
        longDescription = "A nourishing body oil for post-shower care. Massage a small amount into damp skin for a soft, comfortable glow.",
    ),
    Product(
        id = "botanical-hair-mask",
        name = "Botanical Hair Mask",
        description = "A weekly moment of care",
        category = "Hair Care",
        priceEtb = 1540,
        rating = 4.6f,
        reviewCount = 12,
        imageUrl = "https://images.pexels.com/photos/7428102/pexels-photo-7428102.jpeg?cs=srgb&dl=pexels-cottonbro-7428102.jpg&fm=jpg",
        imageTone = ProductImageTone.Sage,
        availableQuantity = 7,
        longDescription = "A weekly hair mask that adds a moment of care to wash day. Smooth through the lengths, leave for several minutes, then rinse thoroughly.",
    ),
    Product(
        id = "hibiscus-balance-toner",
        name = "Hibiscus Balance Toner",
        description = "A fresh, light layer after cleansing",
        category = "Facial Care",
        priceEtb = 980,
        rating = 4.7f,
        reviewCount = 14,
        imageUrl = "https://images.pexels.com/photos/8709603/pexels-photo-8709603.jpeg?cs=srgb&dl=pexels-liana-horodetska-5077625-8709603.jpg&fm=jpg",
        imageTone = ProductImageTone.Clay,
        availableQuantity = 16,
        longDescription = "A refreshing toner for the step between cleansing and moisturizing. Its light, water-like texture leaves skin feeling comfortable and ready for the rest of your routine.",
    ),
    Product(
        id = "barrier-comfort-cream",
        name = "Barrier Comfort Cream",
        description = "Comforting moisture for dry-feeling skin",
        category = "Moisturizers",
        priceEtb = 1820,
        rating = 4.8f,
        reviewCount = 11,
        imageUrl = "https://images.pexels.com/photos/13794471/pexels-photo-13794471.jpeg?cs=srgb&dl=pexels-bphet-13794471.jpg&fm=jpg",
        imageTone = ProductImageTone.Cream,
        availableQuantity = 8,
        longDescription = "A rich, cushiony cream for skin that needs extra comfort. Use as the final step in an evening routine or wherever skin feels dry.",
    ),
    Product(
        id = "hyaluronic-dew-serum",
        name = "Hyaluronic Dew Serum",
        description = "A hydrating serum with a dewy finish",
        category = "Serums",
        priceEtb = 2180,
        rating = 4.9f,
        reviewCount = 9,
        imageUrl = "https://images.pexels.com/photos/14920146/pexels-photo-14920146.jpeg?cs=srgb&dl=pexels-luchik-14920146.jpg&fm=jpg",
        imageTone = ProductImageTone.Sand,
        badge = "NEW",
        availableQuantity = 10,
        longDescription = "A lightweight hydrating serum for morning or evening. Apply to slightly damp skin, then follow with moisturizer to help hold in a comfortable, fresh feel.",
    ),
    Product(
        id = "citrus-glow-essence",
        name = "Citrus Glow Essence",
        description = "A bright, silky step for your routine",
        category = "Serums",
        priceEtb = 1980,
        rating = 4.6f,
        reviewCount = 8,
        imageUrl = homePromoImageUrl,
        imageTone = ProductImageTone.Clay,
        availableQuantity = 13,
        longDescription = "A silky essence that fits easily into a simple routine. Smooth a few drops over clean skin before applying moisturizer.",
    ),
)

val featuredProducts = mockProductCatalog.take(4)
val bestSellingProducts = mockProductCatalog.filter(Product::isBestSeller)

fun findProduct(productId: String): Product? = mockProductCatalog.firstOrNull { it.id == productId }

fun findCategory(categoryId: String): SkincareCategory? =
    skincareCategories.firstOrNull { it.id == categoryId }

fun productsForCategory(category: SkincareCategory): List<Product> =
    mockProductCatalog.filter { it.category == category.name }

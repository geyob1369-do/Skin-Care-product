package com.localskincare.presentation.categories

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.localskincare.core.LocalSkincareSpacing
import com.localskincare.models.SkincareCategory
import com.localskincare.presentation.catalog.CatalogViewModel
import com.localskincare.ui.components.EmptyStateCard
import com.localskincare.ui.components.ErrorStateCard
import com.localskincare.ui.components.LoadingStateCard
import com.localskincare.ui.components.ScreenHeader
import com.localskincare.ui.components.SkincareRemoteImage

@Composable
fun CategoriesScreen(
    viewModel: CatalogViewModel,
    onCategorySelected: (SkincareCategory) -> Unit,
) {
    val state by viewModel.categoriesState.collectAsState()
    LaunchedEffect(Unit) { viewModel.loadCategories() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = LocalSkincareSpacing.screenHorizontal)
            .padding(top = LocalSkincareSpacing.large),
        verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.large),
    ) {
        ScreenHeader(
            eyebrow = "YOUR ROUTINE, YOUR WAY",
            title = "Shop by category",
            description = "A considered edit for every part of your daily ritual.",
        )
        when {
            state.isLoading && state.categories.isEmpty() -> {
                LoadingStateCard("Loading categories...")
            }
            state.error != null && state.categories.isEmpty() -> {
                ErrorStateCard(
                    message = state.error.orEmpty(),
                    onRetry = viewModel::loadCategories,
                )
            }
            state.categories.isEmpty() -> {
                EmptyStateCard(
                    icon = Icons.AutoMirrored.Filled.List,
                    title = "No categories yet",
                    message = "Categories will appear here as soon as they are added.",
                    actionLabel = "Try again",
                    onAction = viewModel::loadCategories,
                )
            }
            else -> {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    contentPadding = PaddingValues(bottom = LocalSkincareSpacing.large),
                    horizontalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
                    verticalArrangement = Arrangement.spacedBy(LocalSkincareSpacing.medium),
                ) {
                    items(state.categories, key = { it.category.id }) { card ->
                        CategoryCard(
                            category = card.category,
                            productCount = card.productCount,
                            imageUrl = card.previewImageUrl,
                            onClick = { onCategorySelected(card.category) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryCard(
    category: SkincareCategory,
    productCount: Int,
    imageUrl: String?,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surface,
        shadowElevation = 1.dp,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.9f)
                .clip(RoundedCornerShape(24.dp)),
        ) {
            SkincareRemoteImage(
                imageUrl = imageUrl,
                contentDescription = "${category.name} products",
                modifier = Modifier.fillMaxSize(),
                placeholderColor = MaterialTheme.colorScheme.primaryContainer,
                shape = RoundedCornerShape(24.dp),
                showLoadingIndicator = false,
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Transparent,
                            0.25f to Color(0x18303D32),
                            1f to Color(0xE52F4537),
                        ),
                    ),
            )
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(
                    text = category.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.White,
                )
                Text(
                    text = "$productCount curated ${if (productCount == 1) "product" else "products"}",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color.White.copy(alpha = 0.88f),
                )
            }
            Surface(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(11.dp),
                shape = RoundedCornerShape(50),
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.94f),
            ) {
                Text(
                    text = category.mark,
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

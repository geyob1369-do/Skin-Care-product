package com.localskincare.presentation.catalog

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.localskincare.core.AppContainer
import com.localskincare.data.remote.ApiException
import com.localskincare.data.repository.CatalogRepository
import com.localskincare.models.Product
import com.localskincare.models.SkincareCategory
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HomeUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val featured: List<Product> = emptyList(),
    val bestSellers: List<Product> = emptyList(),
    val categories: List<SkincareCategory> = emptyList(),
)

data class SearchUiState(
    val query: String = "",
    val isSearching: Boolean = false,
    val results: List<Product> = emptyList(),
    val error: String? = null,
)

data class CategoryCardUi(
    val category: SkincareCategory,
    val productCount: Int,
    val previewImageUrl: String?,
)

data class CategoriesUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val categories: List<CategoryCardUi> = emptyList(),
)

data class CategoryProductsUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val categoryFound: Boolean = true,
    val categoryName: String? = null,
    val products: List<Product> = emptyList(),
    val total: Int = 0,
)

data class ProductDetailsUiState(
    val isLoading: Boolean = true,
    val error: String? = null,
    val notFound: Boolean = false,
    val product: Product? = null,
)

/** Loads catalog data for Home, Categories, category catalogs and product details. */
class CatalogViewModel(private val repository: CatalogRepository) : ViewModel() {
    private val _homeState = MutableStateFlow(HomeUiState())
    val homeState: StateFlow<HomeUiState> = _homeState.asStateFlow()

    private val _searchState = MutableStateFlow(SearchUiState())
    val searchState: StateFlow<SearchUiState> = _searchState.asStateFlow()

    private val _categoriesState = MutableStateFlow(CategoriesUiState())
    val categoriesState: StateFlow<CategoriesUiState> = _categoriesState.asStateFlow()

    private val _categoryState = MutableStateFlow(CategoryProductsUiState())
    val categoryState: StateFlow<CategoryProductsUiState> = _categoryState.asStateFlow()

    private val _productState = MutableStateFlow(ProductDetailsUiState())
    val productState: StateFlow<ProductDetailsUiState> = _productState.asStateFlow()

    private var searchJob: Job? = null

    fun loadHome() {
        viewModelScope.launch {
            _homeState.update { it.copy(isLoading = it.featured.isEmpty(), error = null) }
            try {
                val (featured, topRated, categories) = coroutineScope {
                    val featuredAsync = async { repository.featured(limit = 4) }
                    val topRatedAsync = async {
                        repository.products(limit = 10, sort = "rating_desc")
                    }
                    val categoriesAsync = async { repository.categories() }
                    Triple(featuredAsync.await(), topRatedAsync.await(), categoriesAsync.await())
                }
                val featuredIds = featured.map { it.id }.toSet()
                val bestSellers = topRated.items.filter { it.id !in featuredIds }.take(4)
                _homeState.value = HomeUiState(
                    isLoading = false,
                    error = null,
                    featured = featured,
                    bestSellers = bestSellers,
                    categories = categories,
                )
            } catch (err: ApiException) {
                _homeState.update { it.copy(isLoading = false, error = err.message) }
            } catch (_: Exception) {
                _homeState.update {
                    it.copy(isLoading = false, error = "Could not load products. Please try again.")
                }
            }
        }
    }

    /** Updates the search text and runs the backend product search with a short delay. */
    fun onSearchQueryChange(query: String) {
        searchJob?.cancel()
        val trimmed = query.trim()
        if (trimmed.isEmpty()) {
            _searchState.value = SearchUiState(query = query)
            return
        }
        _searchState.update { it.copy(query = query, isSearching = true, error = null) }
        searchJob = viewModelScope.launch {
            delay(350)
            try {
                val page = repository.products(limit = 20, search = trimmed)
                _searchState.update { current ->
                    if (current.query.trim() != trimmed) {
                        current
                    } else {
                        current.copy(isSearching = false, results = page.items, error = null)
                    }
                }
            } catch (err: ApiException) {
                _searchState.update { current ->
                    if (current.query.trim() != trimmed) {
                        current
                    } else {
                        current.copy(isSearching = false, error = err.message)
                    }
                }
            } catch (_: Exception) {
                _searchState.update { current ->
                    if (current.query.trim() != trimmed) {
                        current
                    } else {
                        current.copy(isSearching = false, error = "Search failed. Please try again.")
                    }
                }
            }
        }
    }

    fun retrySearch() {
        onSearchQueryChange(_searchState.value.query)
    }

    fun loadCategories() {
        viewModelScope.launch {
            _categoriesState.update { it.copy(isLoading = true, error = null) }
            try {
                val categories = repository.categories()
                val cards = coroutineScope {
                    categories.map { category ->
                        async {
                            val page = try {
                                repository.products(limit = 1, categoryId = category.id)
                            } catch (err: ApiException) {
                                if (err.isUnauthorized) throw err
                                null
                            }
                            CategoryCardUi(
                                category = category,
                                productCount = page?.total ?: 0,
                                previewImageUrl = page?.items?.firstOrNull()?.imageUrl
                                    ?: category.imageUrl,
                            )
                        }
                    }.awaitAll()
                }
                _categoriesState.value = CategoriesUiState(isLoading = false, categories = cards)
            } catch (err: ApiException) {
                _categoriesState.update { it.copy(isLoading = false, error = err.message) }
            } catch (_: Exception) {
                _categoriesState.update {
                    it.copy(isLoading = false, error = "Could not load categories. Please try again.")
                }
            }
        }
    }

    fun loadCategory(categoryId: Int) {
        viewModelScope.launch {
            _categoryState.value = CategoryProductsUiState(isLoading = true)
            try {
                val (categories, page) = coroutineScope {
                    val categoriesAsync = async { repository.categories() }
                    val pageAsync = async {
                        repository.products(limit = 100, categoryId = categoryId)
                    }
                    categoriesAsync.await() to pageAsync.await()
                }
                val category = categories.firstOrNull { it.id == categoryId }
                _categoryState.value = CategoryProductsUiState(
                    isLoading = false,
                    error = null,
                    categoryFound = category != null,
                    categoryName = category?.name,
                    products = page.items,
                    total = page.total,
                )
            } catch (err: ApiException) {
                _categoryState.value = CategoryProductsUiState(isLoading = false, error = err.message)
            } catch (_: Exception) {
                _categoryState.value = CategoryProductsUiState(
                    isLoading = false,
                    error = "Could not load products. Please try again.",
                )
            }
        }
    }

    fun loadProduct(productId: Int) {
        viewModelScope.launch {
            _productState.value = ProductDetailsUiState(isLoading = true)
            try {
                val product = repository.product(productId)
                _productState.value = ProductDetailsUiState(isLoading = false, product = product)
            } catch (err: ApiException) {
                if (err.status == 404) {
                    _productState.value = ProductDetailsUiState(isLoading = false, notFound = true)
                } else {
                    _productState.value = ProductDetailsUiState(isLoading = false, error = err.message)
                }
            } catch (_: Exception) {
                _productState.value = ProductDetailsUiState(
                    isLoading = false,
                    error = "Could not load this product. Please try again.",
                )
            }
        }
    }

    companion object {
        fun factory(container: AppContainer): ViewModelProvider.Factory = viewModelFactory {
            initializer { CatalogViewModel(container.catalogRepository) }
        }
    }
}

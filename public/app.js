const $ = (id) => document.getElementById(id);
let currentUser = null;

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function showToast(msg, isError = false) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.className = isError ? 'toast error' : 'toast';
  setTimeout(() => toast.classList.add('hidden'), 3200);
}

async function api(url, options = {}) {
  $('spinner').classList.remove('hidden');
  try {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  } finally {
    $('spinner').classList.add('hidden');
  }
}

// Multi-Page Router
function navigateTo(page) {
  document.querySelectorAll('.page-view').forEach((el) => el.classList.add('hidden'));
  document.querySelectorAll('.nav-link').forEach((el) => el.classList.remove('active'));

  if (!currentUser) {
    $('page-auth').classList.remove('hidden');
    return;
  }

  const validPages = ['recipes', 'editor', 'profile', 'admin'];
  const target = validPages.includes(page) ? page : 'recipes';

  if (target === 'admin' && currentUser.role !== 'admin') {
    window.location.hash = '#recipes';
    return;
  }

  $(`page-${target}`).classList.remove('hidden');
  const activeLink = document.querySelector(`.nav-link[data-page="${target}"]`);
  if (activeLink) activeLink.classList.add('active');

  if (target === 'recipes') loadRecipes();
  if (target === 'admin') loadAdminUsers();
}

window.addEventListener('hashchange', () => {
  const page = window.location.hash.replace('#', '') || 'recipes';
  navigateTo(page);
});

async function init() {
  try {
    const user = await api('/api/me');
    enterApp(user);
  } catch {
    currentUser = null;
    navigateTo('auth');
  }
}

function enterApp(user) {
  currentUser = user;
  $('main-nav').classList.remove('hidden');
  $('nav-actions').classList.remove('hidden');
  $('user-badge').textContent = `${user.username} (${user.role})`;
  $('profile-username').textContent = user.username;
  $('profile-role').textContent = user.role;
  $('note-input').value = user.dietary_note || '';

  if (user.role === 'admin') {
    $('admin-nav-link').classList.remove('hidden');
  } else {
    $('admin-nav-link').classList.add('hidden');
  }

  const initialPage = window.location.hash.replace('#', '') || 'recipes';
  if (!window.location.hash) {
    window.location.hash = '#recipes';
  } else {
    navigateTo(initialPage);
  }
}

// Features 1 & 2: Register / Log In
$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = e.submitter?.dataset.mode || 'login';
  const username = $('username').value;
  const password = $('password').value;

  try {
    const user = await api(`/api/auth/${mode}`, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    showToast(mode === 'register' ? 'Account created!' : 'Welcome back!');
    enterApp(user);
  } catch (err) {
    showToast(err.message, true);
  }
});

// Feature 3: Logout
$('logout-btn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  window.location.hash = '';
  location.reload();
});

// Feature 5: Update Dietary Note
$('note-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/me/note', {
      method: 'PUT',
      body: JSON.stringify({ dietary_note: $('note-input').value }),
    });
    showToast('Kitchen profile note saved.');
  } catch (err) {
    showToast(err.message, true);
  }
});

// Features 6 & 8: Create or Update Recipe
$('recipe-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('edit-recipe-id').value;
  const payload = {
    title: $('recipe-title').value,
    ingredients: $('recipe-ingredients').value,
    category: $('recipe-category').value,
    protein_grams: $('recipe-protein').value,
  };

  try {
    if (id) {
      await api(`/api/recipes/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Recipe updated.');
    } else {
      await api('/api/recipes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Recipe added to shelf!');
    }
    resetRecipeForm();
    window.location.hash = '#recipes';
  } catch (err) {
    showToast(err.message, true);
  }
});

function resetRecipeForm() {
  $('edit-recipe-id').value = '';
  $('recipe-form').reset();
  $('recipe-form-title').textContent = 'Add New Recipe';
  $('save-recipe-btn').textContent = 'Save Recipe';
  $('cancel-edit-btn').classList.add('hidden');
}

$('cancel-edit-btn').addEventListener('click', () => {
  resetRecipeForm();
  window.location.hash = '#recipes';
});

// Features 7, 11, 12, 13: Load, Search & Filter Recipes
async function loadRecipes() {
  const params = new URLSearchParams({
    category: $('filter-category').value,
    favorite: $('filter-favorite').value,
    q: $('search-input').value,
  });

  try {
    const recipes = await api(`/api/recipes?${params}`);
    const list = $('recipe-list');
    const totalProtein = recipes.reduce((sum, r) => sum + (r.protein_grams || 0), 0);
    $('macro-summary').textContent = `Showing ${recipes.length} recipe(s) • Combined Protein: ${totalProtein}g`;

    if (recipes.length === 0) {
      list.innerHTML = `<div class="card" style="grid-column: 1 / -1;"><p class="muted">No recipes found. Click <strong>+ New Recipe</strong> above to add one!</p></div>`;
      return;
    }

    list.innerHTML = recipes
      .map(
        (r) => `
      <article class="recipe-item ${r.favorite ? 'fav' : ''}">
        <div>
          <h3 class="recipe-title">${r.favorite ? '★ ' : ''}${escapeHTML(r.title)}</h3>
          ${r.ingredients ? `<p class="recipe-desc">${escapeHTML(r.ingredients)}</p>` : ''}
          <div>
            <span class="badge">${escapeHTML(r.category)}</span>
            <span class="badge protein">${Number(r.protein_grams)}g Protein</span>
          </div>
        </div>
        <div class="btn-row" style="margin-top:0;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="toggleFavorite(${r.id}, ${
          r.favorite ? 0 : 1
        })" aria-label="Toggle favorite for ${escapeHTML(r.title)}">
            ${r.favorite ? 'Unfavorite' : 'Favorite'}
          </button>
          <button type="button" class="btn btn-outline btn-sm" onclick='startEdit(${JSON.stringify(
            r
          )})' aria-label="Edit ${escapeHTML(r.title)}">
            Edit
          </button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteRecipe(${
            r.id
          })" aria-label="Delete ${escapeHTML(r.title)}">
            Delete
          </button>
        </div>
      </article>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.toggleFavorite = async (id, favorite) => {
  try {
    await api(`/api/recipes/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ favorite }),
    });
    loadRecipes();
  } catch (err) {
    showToast(err.message, true);
  }
};

window.startEdit = (recipe) => {
  $('edit-recipe-id').value = recipe.id;
  $('recipe-title').value = recipe.title;
  $('recipe-ingredients').value = recipe.ingredients;
  $('recipe-category').value = recipe.category;
  $('recipe-protein').value = recipe.protein_grams;
  $('recipe-form-title').textContent = 'Edit Recipe';
  $('save-recipe-btn').textContent = 'Save Changes';
  $('cancel-edit-btn').classList.remove('hidden');
  window.location.hash = '#editor';
};

window.deleteRecipe = async (id) => {
  if (!confirm('Delete this recipe permanently?')) return;
  try {
    await api(`/api/recipes/${id}`, { method: 'DELETE' });
    showToast('Recipe deleted.');
    loadRecipes();
  } catch (err) {
    showToast(err.message, true);
  }
};

$('search-input').addEventListener('input', loadRecipes);
$('filter-category').addEventListener('change', loadRecipes);
$('filter-favorite').addEventListener('change', loadRecipes);

// Feature 14: Export Recipes to JSON
$('export-btn').addEventListener('click', () => {
  window.location.href = '/api/recipes/export';
});

// Feature 15: Admin User Role Management
async function loadAdminUsers() {
  try {
    const users = await api('/api/admin/users');
    $('admin-users-body').innerHTML = users
      .map(
        (u) => `
      <tr>
        <td>${u.id}</td>
        <td>${escapeHTML(u.username)}</td>
        <td>${escapeHTML(u.dietary_note || '—')}</td>
        <td><span class="badge">${escapeHTML(u.role)}</span></td>
        <td>
          <button type="button" class="btn btn-outline btn-sm" onclick="toggleRole(${u.id}, '${
          u.role === 'admin' ? 'user' : 'admin'
        }')">
            Make ${u.role === 'admin' ? 'User' : 'Admin'}
          </button>
        </td>
      </tr>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, true);
  }
}

window.toggleRole = async (id, role) => {
  try {
    await api(`/api/admin/users/${id}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    showToast('User role updated.');
    loadAdminUsers();
  } catch (err) {
    showToast(err.message, true);
  }
};

init();
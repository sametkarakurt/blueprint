async function load() {
  const res = await fetch('/api/meals');
  const { items } = await res.json();
  document.getElementById('list').innerHTML = items
    .map((m) => `<li class="card"><b>${m.name}</b> <span>${m.kcal} kcal</span> <small>${m.date}</small></li>`)
    .join('');
}
document.getElementById('refresh').addEventListener('click', load);
load();

/* Skeleton: the search arrives with the dictionary data. */
'use strict';
document.getElementById('search').addEventListener('submit', ev => {
  ev.preventDefault();
  document.getElementById('page').textContent = 'Data kamus sedang disediakan. The dictionary data is being prepared.';
});
addEventListener('hashchange', () => document.getElementById('search').requestSubmit());

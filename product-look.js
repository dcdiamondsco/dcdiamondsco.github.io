(function(){
  function build(){
    var art=document.querySelector('[data-signature-config-page] > article.copy, [data-signature-config-page] > .copy');
    if(!art||art.querySelector('.pr-left'))return;
    var hero=art.querySelector('.signature-hero-copy');
    var prev=art.querySelector('.signature-preview');
    var thumbs=art.querySelector('.signature-render-thumbnails');
    var note=art.querySelector('[data-trilogy-preview-note]');
    if(!hero||!prev)return;
    var left=document.createElement('div');left.className='pr-left';
    var right=document.createElement('div');right.className='pr-right';
    [].slice.call(art.children).forEach(function(el){
      if(el===hero)return;
      if(el===prev||el===thumbs||el===note)left.appendChild(el);else right.appendChild(el);
    });
    art.appendChild(left);art.appendChild(right);
    document.body.classList.add('pr-look');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',build);else build();
})();

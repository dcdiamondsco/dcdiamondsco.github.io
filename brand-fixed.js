(function(){
  var mq={matches:true};
  function setup(){
    try{
      if(document.querySelector('.brand-block'))return;
      var a=document.querySelector('.top > a, header a.brand, header .brand, .brand-lockup > a.brand, .editorial-brand, header a[aria-label*="home" i]');
      if(!a){a=document.createElement('a');a.className='brand lfx-autohome';a.href='/index.html';a.setAttribute('aria-label','LADFOX home');a.innerHTML='<img src="/Images/Logo-no-background-480.webp" alt="LADFOX" width="480" height="320">';document.body.insertBefore(a,document.body.firstChild);}
      var host=a.closest('header,.top')||(a.classList.contains('lfx-autohome')?null:a.parentElement);
      if(a.classList.contains('editorial-brand')||!a.querySelector('img')){
        a.innerHTML='<img src="/Images/Logo-no-background-480.webp" alt="LADFOX" width="480" height="320">';
      }
      var tag=document.querySelector('.lfx-tag');
      var tagHome=tag?{p:tag.parentNode,n:tag.nextSibling}:null;
      if(!tag){tag=document.createElement('p');tag.textContent='Family-run Hatton Garden jeweller';}
      var aHome={p:a.parentNode,n:a.nextSibling};
      function apply(){
        if(mq.matches){
          a.classList.add('lfx-pin');tag.classList.add('lfx-pin-tag');if(host)host.classList.add('lfx-pin-host');
          document.body.insertBefore(tag,document.body.firstChild);
          document.body.insertBefore(a,document.body.firstChild);
        }else{
          a.classList.remove('lfx-pin');tag.classList.remove('lfx-pin-tag');if(host)host.classList.remove('lfx-pin-host');
          aHome.p.insertBefore(a,aHome.n&&aHome.n.parentNode===aHome.p?aHome.n:null);
          if(tagHome)tagHome.p.insertBefore(tag,tagHome.n&&tagHome.n.parentNode===tagHome.p?tagHome.n:null);else if(tag.parentNode)tag.parentNode.removeChild(tag);
        }
      }

      var rv=document.querySelector('.brand-review-link');
      if(!rv){
        rv=document.createElement('a');rv.className='brand-review-link';rv.target='_blank';rv.rel='noopener';rv.setAttribute('aria-label','Read Ladfox Google reviews');
        rv.href='https://www.google.com/search?q=ladfox+london&oq=ladfox+londo&sourceid=chrome&ie=UTF-8#lrd=0x48761b9ead271775:0xc2d0822fe5763a31,1,,,,';
        rv.innerHTML='<img class="brand-review-badge" src="/assets/images/google-reviews-yellow-240.webp" alt="Ladfox Google reviews badge" width="240" height="160">';
      }
      /*lfx-dupbadge*/document.querySelectorAll('.brand-review-badge').forEach(function(i){if(!rv.contains(i)){var h=i.closest('a')||i;if(h!==rv&&h.parentNode)h.parentNode.removeChild(h);}});rv.classList.add('lfx-pin-review');document.body.insertBefore(rv,document.body.firstChild);
      apply();
      
    }catch(e){}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})();
/*lfx-heading-release*/
(function(){
  var mq=window.matchMedia('(max-width:720px)');
  function init(){
    var h=document.querySelector('.home-process .hp-pin .home-section-heading');
    var pin=document.querySelector('.home-process .hp-pin');
    var st=document.querySelector('.home-process .hp-step');
    if(!h||!pin||!st)return;
    function upd(){
      if(!mq.matches){h.style.transform='';return;}
      var topv=parseFloat(getComputedStyle(st).top)||0;
      var limit=topv+st.offsetHeight;          // pin bottom when the last step is released
      var off=pin.getBoundingClientRect().bottom-limit;
      h.style.transform=off<0?'translateY('+off+'px)':'';
    }
    window.addEventListener('scroll',upd,{passive:true});window.addEventListener('resize',upd);upd();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
/*lfx-testimonial-height*/
(function(){
  function init(){
    var sl=document.querySelector('[data-testimonials-slider]');
    var tr=sl&&sl.querySelector('.testimonials-track');
    if(!sl||!tr)return;
    var items=[].slice.call(tr.querySelectorAll('.testimonial'));
    if(!items.length)return;
    sl.style.transition='height .35s ease';
    function idx(){var m=/translateX\(-?([\d.]+)%\)/.exec(tr.style.transform||'');return m?Math.round(parseFloat(m[1])/100):0;}
    function fit(){var a=items[Math.min(idx(),items.length-1)];if(a)sl.style.height=a.offsetHeight+'px';}
    new MutationObserver(fit).observe(tr,{attributes:true,attributeFilter:['style']});
    window.addEventListener('resize',fit);window.addEventListener('load',fit);
    [].forEach.call(sl.querySelectorAll('img'),function(i){i.addEventListener('load',fit)});
    fit();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
/*lfx-top-fade*/
(function(){
  function init(){
    if(document.querySelector('.lfx-topfade'))return;
    var d=document.createElement('div');d.className='lfx-topfade';d.setAttribute('aria-hidden','true');
    document.body.appendChild(d);
    var tick=false;
    function upd(){tick=false;d.style.opacity=Math.min(Math.max(window.scrollY/50,0),1).toFixed(3);}
    function on(){if(!tick){tick=true;requestAnimationFrame(upd)}}
    window.addEventListener('scroll',on,{passive:true});upd();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();

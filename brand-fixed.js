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
/*lfx-hero-away*/
(function(){
  function init(){
    var hero=document.querySelector('main .hero')||document.querySelector('.hero');
    var tgt=document.querySelector('.lfx-happy');
    if(!hero||!tgt)return;
    var rm=window.matchMedia('(prefers-reduced-motion: reduce)').matches,tick=false;
    function upd(){
      tick=false;
      var vh=window.innerHeight,top=tgt.getBoundingClientRect().top;
      var p=Math.max(0,Math.min(1,(vh*0.62-top)/(vh*0.34)));
      hero.style.opacity=String(1-p);
      hero.style.transform=(rm||p===0)?'':'translateY('+(-p*70).toFixed(1)+'px)';
      hero.style.filter=(rm||p===0)?'':'blur('+(p*6).toFixed(1)+'px)';
      hero.style.pointerEvents=p>0.9?'none':'';
      hero.style.willChange=p>0&&p<1?'opacity,transform':'';
    }
    function on(){if(!tick){tick=true;requestAnimationFrame(upd)}}
    window.addEventListener('scroll',on,{passive:true});window.addEventListener('resize',on);upd();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();

import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from './connectivity.service';

describe('ConnectivityService', () => {
  function connection(online: boolean): jasmine.Spy {
    return spyOnProperty(navigator, 'onLine', 'get').and.returnValue(online);
  }

  it('starts with what the browser says', () => {
    connection(false);

    expect(TestBed.inject(ConnectivityService).online()).toBeFalse();
  });

  it('follows the browser when the network goes away and comes back', () => {
    const onLine = connection(true);
    const service = TestBed.inject(ConnectivityService);
    expect(service.online()).toBeTrue();

    onLine.and.returnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(service.online()).toBeFalse();

    onLine.and.returnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(service.online()).toBeTrue();
  });

  it('stops listening once the app is destroyed', () => {
    const onLine = connection(true);
    const service = TestBed.inject(ConnectivityService);

    TestBed.resetTestingModule();
    onLine.and.returnValue(false);
    window.dispatchEvent(new Event('offline'));

    expect(service.online()).toBeTrue();
  });
});

import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { IsbnLookup } from '../models';
import { IsbnService } from './isbn.service';

const book: IsbnLookup = {
  isbn13: '9788437604947',
  found: true,
  title: 'El año del pingüino',
  author: 'Ana Pérez',
  pages: 493,
  source: 'Open Library'
};

describe('IsbnService', () => {
  let service: IsbnService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(IsbnService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('asks the server for the ISBN and unwraps the answer', () => {
    let result: IsbnLookup | undefined;
    service.lookup('9788437604947').subscribe((found) => (result = found));

    httpMock
      .expectOne(`${environment.apiUrl}/isbn/9788437604947`)
      .flush({ success: true, message: 'OK', data: book, timestamp: '' });

    expect(result).toEqual(book);
  });

  it('url-encodes what it is given', () => {
    service.lookup('978 0').subscribe();

    httpMock.expectOne(`${environment.apiUrl}/isbn/978%200`).flush({ success: true, message: 'OK', data: book, timestamp: '' });
  });
});

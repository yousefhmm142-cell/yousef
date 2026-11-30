import { expect, it } from 'vitest'
import { subscriberAreas, toggleTaskType } from './AreaTaskFields'
import { readSubscribersFile } from './subscribers'

it('imports and deduplicates the second area column without using board numbers', async () => {
  const csv = 'اسم المشترك,المنطقة,المنطقة ٢ (محدثة),الطبلون\nزبون تجريبي,المنطقة الأولى,أبو شمالة,361\nزبون ثاني,مكان ثاني,ابو  شماله,362\nزبون ثالث,مكان ثالث,المخيم الجديد,363\nزبون رابع,مكان رابع,,364'
  const rows = await readSubscribersFile({ name: 'fixture.csv', text: async () => csv } as File)
  expect(rows[0]).toMatchObject({ a: 'أبو شمالة', b: '361' })
  expect(new Set(subscriberAreas(rows))).toEqual(new Set(['أبو شمالة','المخيم الجديد']))
})

it('keeps area jobs together and switches away from subscriber jobs when targeting areas', () => {
  const types = ['تفتيش','القراءات','متابعة تحصيل','فحص ساعة'].map((name,i) => ({id:i+1,name,isActive:true,sortOrder:i}))
  expect(toggleTaskType([1,4], 2, types)).toEqual([2])
  expect(toggleTaskType([2], 3, types)).toEqual([2,3])
  expect(toggleTaskType([2,3], 2, types)).toEqual([3])
  expect(toggleTaskType([2,3], 1, types)).toEqual([1])
})
